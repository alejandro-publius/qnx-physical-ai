import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { simulate } from './model.mjs';

const sources = ['model.mjs', 'run.sh', 'relay.c', 'evidence.mjs', 'cli.mjs'];
const manifestPath = '.genome-lab/manifest.json';
const workflowPath = '.github/workflows/genome-lab.yml';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// The ZIP writer accepts strings. Reject files that cannot make a byte-exact round trip.
function source(name) {
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const fd = openSync(new URL(name, import.meta.url), flags);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !stat.size || stat.size > 256 * 1024) {
      throw new Error(`Expected a nonempty regular source file up to 256 KiB for ${name}.`);
    }
    const bytes = readFileSync(fd);
    const text = bytes.toString('utf8');
    if (bytes.includes(0) || !bytes.equals(Buffer.from(text))) {
      throw new Error(`Invalid UTF-8 source file ${name}.`);
    }
    return text;
  } finally {
    closeSync(fd);
  }
}

function workflowFor({ target, config, sha256: hashes }, digest) {
  const { scenario, seed, budget, repair } = config;
  const args = `${scenario} ${target} ${seed} ${budget}${repair ? ' --repair' : ''}`;
  const checks = Object.entries({ ...hashes, [manifestPath]: digest })
    .map(([path, hash]) => `${hash}  ${path}`).join('\n          ');
  const host = target === 'host';
  const requirements = host
    ? '# Synthetic POSIX pipe preview. Requires Bash and a C11 compiler.'
    : `# Restrict the isolated runner to this reviewed default-branch workflow.
# Source QNX SDP 8 and provision QNXHUB_SSH, keys and known_hosts on the runner
# for a running QNX OS 8 ${target} target.`;
  const guard = host ? '' : `
    if: github.event.repository.private && !github.event.repository.fork && github.ref == format('refs/heads/{0}', github.event.repository.default_branch)
    concurrency:
      group: qnx-hub-${target}
      cancel-in-progress: false`;
  // GitHub expressions compare branches case-insensitively. Check exact spelling before checkout.
  const exactBranch = host ? '' : `
      - name: Require the exact default branch
        shell: bash
        env:
          DEFAULT_BRANCH: \${{ github.event.repository.default_branch }}
        run: |
          [[ "$GITHUB_REF" == "refs/heads/$DEFAULT_BRANCH" ]]`;

  return `${requirements}
name: Genome Lab (${host ? 'host preview' : target})
on:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  relay:${guard}
    runs-on: ${host ? 'ubuntu-24.04' : `[self-hosted, linux, qnx8, ${target}]`}
    timeout-minutes: 10
    steps:${exactBranch}
      - name: Check out the synthetic relay
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          persist-credentials: false
          sparse-checkout-cone-mode: false
          sparse-checkout: |
            /.genome-lab/
      - name: Set up Node.js
        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version: '24'
          package-manager-cache: false
      - name: Check bundle integrity, run the relay and verify the report
        id: relay
        shell: bash
        run: |
          set -euo pipefail
          umask 077
          [[ -d .genome-lab && ! -L .genome-lab ]] || exit 2
          work=$(mktemp -d "$RUNNER_TEMP/genome-lab.XXXXXXXX")
          mkdir "$work/.genome-lab"
          for name in ${sources.join(' ')} manifest.json; do
            [[ -f ".genome-lab/$name" && ! -L ".genome-lab/$name" ]] || exit 2
            cp ".genome-lab/$name" "$work/.genome-lab/$name"
          done
          cd "$work"
          # Verify the isolated copy before loading any of its code.
          sha256sum -c - <<'CHECKSUMS' || exit 2
          ${checks}
          CHECKSUMS
          status=0
          node .genome-lab/cli.mjs run ${args} > genome-report.json || status=$?
          [[ $status -le 1 && -s genome-report.json ]] || exit 2
          verified=0
          node .genome-lab/cli.mjs verify genome-report.json > verified.json || verified=$?
          [[ $verified -eq $status ]] || exit 2
          # Exit 1 can also mean a process error. Require the replayed report itself.
          cmp -s genome-report.json verified.json || exit 2
          cat verified.json
          echo "report=$work/genome-report.json" >> "$GITHUB_OUTPUT"
          exit "$status"
      - name: Save verified evidence even on a policy miss
        if: \${{ !cancelled() && steps.relay.outputs.report != '' }}
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7
        with:
          name: genome-lab-${target}
          path: \${{ steps.relay.outputs.report }}
          if-no-files-found: error
`;
}

export async function genomeBundle(config = {}, target = 'host') {
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) {
    throw new Error('Target must be host, x86_64 or aarch64le.');
  }
  const normalized = simulate(config).config;
  const files = {};
  const hashes = {};
  for (const name of sources) {
    const path = '.genome-lab/' + name;
    files[path] = source(name);
    hashes[path] = sha256(files[path]);
  }
  // The digest covers the exact manifest bytes, including the normalized arguments.
  const manifest = { schema: 1, target, config: normalized, sha256: hashes };
  files[manifestPath] = JSON.stringify(manifest, null, 2) + '\n';
  const digest = sha256(files[manifestPath]);
  const workflow = workflowFor(manifest, digest);
  files[workflowPath] = workflow;
  return { files, workflow, digest };
}
