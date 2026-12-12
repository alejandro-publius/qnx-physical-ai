import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { readText } from './installed-run.mjs';
import { validateCase } from '../replay/model.mjs';

const runtime = ['model.mjs', 'evidence.mjs', 'cli.mjs', 'run.sh', 'transport.h', 'scoreboard.c', 'platform.c'];
const manifest = '.qnx-replay/manifest.json';
const sha256 = text => createHash('sha256').update(text).digest('hex');
const json = data => JSON.stringify(data, null, 2) + '\n';

function instructions(consumer) {
  return `# Reuse a display regression

Review the archive in an empty folder first. Copy both hidden directories
into your repository without overwriting existing files. Commit them together.
The workflow runs on pull requests and by manual dispatch. It needs no Hub
checkout, npm packages, credentials, hardware or QNX SDK for the host example.

## Run the included example

From the repository root, use Node 22.14+, Bash and a C11 compiler named cc on
macOS or Linux. Run these separately so you can inspect each exit status.

\`\`\`sh
node .qnx-replay/cli.mjs run .qnx-replay/case.json ${consumer} fixed host > fixed.json
node .qnx-replay/cli.mjs verify fixed.json
node .qnx-replay/cli.mjs run .qnx-replay/case.json ${consumer} legacy host > legacy.json
\`\`\`

Switch between scoreboard and platform to try the same case in two C programs.
The legacy example accepts delayed updates from a previous generation. It only
fails when those updates produce a visible mismatch in this case.

## Test your own application

1. Start your display in a fresh session. Feed the events from case.json
   in array order, including duplicates and old messages. A new generation
   begins a fresh sequence. Within a generation only higher sequence numbers
   should change the display. Ignore updates from older generations.
2. After each event, record the integer actually displayed, including when
   it stays unchanged. Save one JSON array of integers from 0 to 99. For
   example, three events might produce \`[5, 9, 9]\`. An independent observer
   should capture the values, without consulting the expected output.
3. Check the recording locally.

\`\`\`sh
node .qnx-replay/cli.mjs check .qnx-replay/case.json .qnx-replay/observations.json
\`\`\`

For continuous testing, change \`REPLAY_INPUT: example\` to \`REPLAY_INPUT: observations\`
in .github/workflows/qnx-replay.yml. Have your reviewed test step write a fresh
.qnx-replay/observations.json before the replay step. The checkout initially
selects only .qnx-replay, so expand it if your application needs other paths.
Keep the observations file out of Git for live tests. A committed recording
only tests that snapshot. The observations mode fails if the recording is
absent or incomplete. The example mode only tests the included consumer
and refuses to ignore a recording left at the observations path.

## Read the outcome

Exit 0 means the displayed values match. Exit 1 means a mismatch, with the
first differing event numbered from 1. Exit 2 means invalid input or setup.
CI retains the JSON report for both matches and mismatches. The checks cover
values. Physical display timing and device identity remain unverified.
The Ubuntu job does not establish execution on QNX. Verify the manifest against
the original export digest and review the workflow before trusting changes.
For a different case, export a new bundle so its checksums stay consistent.
`;
}

function workflowFor(consumer, hashes, digest) {
  // Stage only the exact exported files. No pattern is supplied by the case.
  const names = Object.keys(hashes).map(path => path.slice('.qnx-replay/'.length)).join(' ');
  const checks = Object.entries({ ...hashes, [manifest]: digest })
    .map(([path, hash]) => `${hash}  ${path}`).join('\n          ');
  return `name: QNX Hub replay (${consumer} host example or observations)
on:
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

env:
  # Set to observations for your own recording. See .qnx-replay/README.md.
  REPLAY_INPUT: example

jobs:
  replay:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          persist-credentials: false
          sparse-checkout-cone-mode: false
          sparse-checkout: |
            /.qnx-replay/
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version: '24'
          package-manager-cache: false
      - name: Check the exported case and replay the selected input
        id: replay
        shell: bash
        run: |
          set -euo pipefail
          umask 077
          [[ -d .qnx-replay && ! -L .qnx-replay ]] || exit 2
          work=$(mktemp -d "$RUNNER_TEMP/qnx-replay.XXXXXXXX")
          mkdir "$work/.qnx-replay"
          for name in ${names} manifest.json; do
            file=".qnx-replay/$name"
            [[ -f "$file" && ! -L "$file" ]] || exit 2
            cp "$file" "$work/$file"
          done
          file=.qnx-replay/observations.json
          case "$REPLAY_INPUT" in
            example)
              [[ ! -e "$file" && ! -L "$file" ]] || { echo "Set REPLAY_INPUT to observations for $file" >&2; exit 2; }
              echo "Checking the bundled ${consumer} on Ubuntu"
              args=(run .qnx-replay/case.json ${consumer} fixed host)
              ;;
            observations)
              [[ -f "$file" && ! -L "$file" ]] || { echo "Missing $file" >&2; exit 2; }
              cp "$file" "$work/$file"
              echo "Checking application observations"
              args=(check .qnx-replay/case.json "$file")
              ;;
            *) echo "Unknown REPLAY_INPUT" >&2; exit 2 ;;
          esac
          cd "$work"
          sha256sum -c - <<'CHECKSUMS' || exit 2
          ${checks}
          CHECKSUMS
          status=0
          node .qnx-replay/cli.mjs "\${args[@]}" > replay-report.json || status=$?
          [[ $status -le 1 && -s replay-report.json ]] || exit 2
          node -e 'const r = require("./replay-report.json"); if (r.passed !== (process.argv[1] === "0")) process.exit(2)' "$status" || exit 2
          echo "report=$work/replay-report.json" >> "$GITHUB_OUTPUT"
          cat replay-report.json
          exit "$status"
      - name: Save the report even on a mismatch
        if: \${{ !cancelled() && steps.replay.outputs.report != '' }}
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7
        with:
          name: qnx-replay-${consumer}
          path: \${{ steps.replay.outputs.report }}
          if-no-files-found: error
`;
}

export function replayBundle(input, consumer) {
  if (!['scoreboard', 'platform'].includes(consumer)) throw new Error('Unknown replay consumer.');
  const scenario = validateCase(input);
  const dir = new URL('../replay/', import.meta.url);
  if (!lstatSync(dir).isDirectory()) throw new Error('Invalid replay source directory.');
  const files = {
    '.qnx-replay/case.json': json(scenario),
    '.qnx-replay/README.md': instructions(consumer),
    '.qnx-replay/LICENSE': readText(new URL('../LICENSE', import.meta.url)),
  };
  for (const name of runtime) files['.qnx-replay/' + name] = readText(new URL(name, dir));
  const hashes = Object.fromEntries(Object.entries(files).map(([path, text]) => [path, sha256(text)]));
  files[manifest] = json({ schema: 1, consumer, sha256: hashes });
  const digest = sha256(files[manifest]);
  const workflow = workflowFor(consumer, hashes, digest);
  files['.github/workflows/qnx-replay.yml'] = workflow;
  return { files, digest, workflow };
}
