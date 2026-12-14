// This module also becomes .qnxhub/run.mjs in a project with no Hub checkout.
// From the project root, use node .qnxhub/run.mjs --verify [trusted-digest]
// or node .qnxhub/run.mjs [trusted-digest] for a JSON report on stdout.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync,
  readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const workflowPath = '.github/workflows/qnx-hub.yml';
export const manifestPath = '.qnxhub/manifest.json';
export const recipePath = '.qnxhub/recipe.json';
const payload = [
  recipePath, '.qnxhub/run.mjs', '.qnxhub/evidence.mjs',
  '.qnxhub/runtime/run.sh', '.qnxhub/runtime/probes.c',
];

export function assertTarget(target) {
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) {
    throw new Error('Target must be host, x86_64 or aarch64le.');
  }
}

export function readText(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !stat.size || stat.size > 1024 * 1024) {
      throw new Error(`Expected a nonempty regular file up to 1 MiB at ${path}.`);
    }
    const bytes = readFileSync(fd);
    const text = bytes.toString('utf8');
    if (bytes.includes(0) || !bytes.equals(Buffer.from(text))) {
      throw new Error(`Expected UTF-8 text at ${path}.`);
    }
    return text;
  } finally {
    closeSync(fd);
  }
}

function workflowFor(target, digest, launcherHash) {
  const host = target === 'host';
  const requirements = host
    ? '# POSIX preview only. Requires Bash and a C11 compiler on the host.'
    : `# Use an isolated Linux runner restricted to this reviewed default-branch workflow.
# Source QNX SDP 8 before starting the runner. Set QNXHUB_SSH in its environment.
# Provision SSH keys and known_hosts for a running QNX OS 8 ${target} target.`;
  const guard = host ? '' : `
    if: github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && !github.event.repository.fork
    concurrency:
      group: qnx-hub-${target}
      cancel-in-progress: false`;
  // GitHub expression string comparisons ignore case. Check the exact
  // default branch spelling before checking out any repository content.
  const exactRef = host ? '' : `
      - name: Require the exact default branch
        shell: bash
        env:
          DEFAULT_BRANCH: \${{ github.event.repository.default_branch }}
        run: |
          [[ "$GITHUB_REF" == "refs/heads/$DEFAULT_BRANCH" ]]`;
  return `${requirements}
# For an offline run, use node .qnxhub/run.mjs from the repository root.
name: QNX Hub (${host ? 'host preview' : target})
on:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  check:${guard}
    runs-on: ${host ? 'ubuntu-24.04' : `[self-hosted, linux, qnx8, ${target}]`}
    timeout-minutes: 10
    steps:${exactRef}
      - name: Check out the dispatched commit
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          persist-credentials: false
          sparse-checkout-cone-mode: false
          sparse-checkout: |
            /.qnxhub/
            /.github/workflows/qnx-hub.yml
      - name: Set up Node.js
        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version: '24'
          package-manager-cache: false
      - name: Verify bundle and measure probes
        id: probes
        shell: bash
        env:
          QNX_HUB_DIGEST: '${digest}'
        run: |
          set -euo pipefail
          [[ ! -L .qnxhub && ! -L .qnxhub/run.mjs && -f .qnxhub/run.mjs ]]
          echo '${launcherHash}  .qnxhub/run.mjs' | sha256sum -c -
          report="$(mktemp -d "$RUNNER_TEMP/qnx-hub.XXXXXXXX")/qnx-hub-report.json"
          status=0
          node .qnxhub/run.mjs "$QNX_HUB_DIGEST" > "$report" || status=$?
          if (( status <= 1 )); then
            test -s "$report"
            echo "report=$report" >> "$GITHUB_OUTPUT"
            cat "$report"
          fi
          exit "$status"
      - name: Archive evidence even when a check fails
        if: \${{ !cancelled() && steps.probes.outputs.report != '' }}
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7
        with:
          name: qnx-hub-${target}
          path: \${{ steps.probes.outputs.report }}
          if-no-files-found: error
`;
}

const sha256 = text => createHash('sha256').update(text).digest('hex');

// Hash a fixed-order list of inputs. The launcher itself contains the entire
// workflow template. This avoids a circular hash of the rendered workflow.
export function assemble(files, target) {
  assertTarget(target);
  const hashes = Object.fromEntries(payload.map(path => [path, sha256(files[path])]));
  const lock = { schema: 1, target, sha256: hashes };
  const digest = sha256(JSON.stringify(lock));
  const manifest = JSON.stringify({ ...lock, digest }, null, 2) + '\n';
  const workflow = workflowFor(target, digest, hashes['.qnxhub/run.mjs']);
  return { files: { ...files, [manifestPath]: manifest, [workflowPath]: workflow }, digest, workflow };
}

function verify(files, expected) {
  const { target } = JSON.parse(files[manifestPath]);
  const bundle = assemble(files, target);
  if (bundle.files[manifestPath] !== files[manifestPath] || bundle.workflow !== files[workflowPath] ||
      (expected !== undefined && expected !== bundle.digest)) {
    throw new Error('Bundle digest or workflow mismatch. Restore the reviewed bundle before running.');
  }
  return { target, digest: bundle.digest };
}

function runProbes(cwd, target, recipe) {
  const args = ['run.sh', target, recipe.steps.join(','), String(recipe.samples)];
  return new Promise((resolveRun, reject) => {
    const child = spawn('/bin/bash', args, {
      cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, BASH_ENV: '', ENV: '', TMPDIR: cwd },
    });
    let stdout = '', stderr = '', failure;
    function stop(message) {
      if (failure) return;
      failure = new Error(message);
      // The compiler or SSH can outlive a shell. End the entire process group.
      try { process.kill(-child.pid, 'SIGKILL'); }
      catch (error) { if (error.code !== 'ESRCH') failure = error; }
    }
    const timer = setTimeout(() => stop('Probe run timed out.'), target === 'host' ? 60_000 : 300_000);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', data => {
        if (failure) return;
        if (stream === child.stdout) stdout += data;
        else stderr += data;
        if (stdout.length + stderr.length > 256 * 1024) stop('Probe output exceeded its limit.');
      });
    }
    child.on('error', error => { failure = error; });
    child.on('close', code => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else if (code !== 0) reject(new Error(stderr.trim() || 'Probe runner failed.'));
      else resolveRun(stdout);
    });
  });
}

export async function measure(files, expected) {
  const { target, digest } = verify(files, expected);
  const recipe = JSON.parse(files[recipePath]);
  // Use the exact verified bytes, even if a working tree changes mid-run.
  const source = Buffer.from(files['.qnxhub/evidence.mjs']).toString('base64');
  const tmp = mkdtempSync(join(tmpdir(), 'qnx-hub-'));
  try {
    for (const name of ['run.sh', 'probes.c']) {
      writeFileSync(join(tmp, name), files[`.qnxhub/runtime/${name}`], { flag: 'wx', mode: 0o600 });
    }
    const { createReport, verifyReport } = await import(`data:text/javascript;base64,${source}`);
    const raw = JSON.parse(await runProbes(tmp, target, recipe));
    const report = createReport(raw, recipe, digest);
    return verifyReport(report, recipe, target, digest);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export async function main() {
  try {
    const args = process.argv.slice(2);
    const verifyOnly = args[0] === '--verify';
    if (verifyOnly) args.shift();
    if (args.length > 1 || (args.length && !/^[0-9a-f]{64}$/.test(args[0]))) {
      throw new Error('Usage: node .qnxhub/run.mjs [--verify] [expected-sha256]');
    }
    const root = resolve(dirname(process.argv[1]), '..');
    for (const path of ['.qnxhub', '.qnxhub/runtime', '.github', '.github/workflows']) {
      if (!lstatSync(join(root, path)).isDirectory()) {
        throw new Error(`Expected a directory without symlinks at ${path}.`);
      }
    }
    const files = Object.fromEntries([...payload, manifestPath, workflowPath]
      .map(path => [path, readText(join(root, path))]));
    if (verifyOnly) {
      console.log(verify(files, args[0]).digest);
      return;
    }
    const report = await measure(files, args[0]);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.passed ? 0 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
