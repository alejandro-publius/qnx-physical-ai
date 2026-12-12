# Compare saved display runs

From the Hub directory, compare a host baseline with a second pair of recorded outputs.

```sh
node scripts/compare-targets.mjs host-pair.json other-pair.json
```

Each JSON file must contain exactly `legacy` and `fixed` reports for one case, consumer and target. The first pair must be labeled `host`. The second may be labeled `x86_64`, `aarch64le` or `host`. Both pairs must use the same case and consumer. See [recording a QNX pair](replay.md#on-qnx-8) for the native setup.

The inspector runs offline. It checks all four reports against local replay sources and recalculates verdicts from the recorded values. Anyone with these sources can construct consistent reports. The labels cannot establish where a run occurred. Timing, transport and hardware behavior remain unverified.

## Read the result

| Exit | Meaning |
| --- | --- |
| 0 | Both runs showed identical values for each mode. They may share a bug. |
| 1 | At least one mode produced different values. |
| 2 | Invalid input or incompatible reports. See standard error. |

For each mode, `firstDifference` gives the first event where the runs differed and the two values. Within `host` and `other`, `mismatches` lists every departure from the expected value. `recovery` gives the first subsequent fresh revision where observed and expected values agree and at least one changed. A stale packet can match by chance. All positions count from one and missing positions are `null`.

## Try two local runs

This example requires a host C compiler and Node 22.14 or later. It writes two new files in a temporary directory.

```sh
lab=$(mktemp -d)
node --input-type=module - "$lab" <<'JS'
import { writeFileSync } from 'node:fs';
import { readJSON, runReplay } from './replay/evidence.mjs';
const scenario = readJSON('replay/late-score.json');
for (const file of ['baseline', 'repeat']) {
  const legacy = await runReplay(scenario, 'scoreboard', 'legacy');
  const fixed = await runReplay(scenario, 'scoreboard', 'fixed');
  writeFileSync(process.argv[2] + '/' + file + '.json', JSON.stringify({ legacy, fixed }));
}
JS
node scripts/compare-targets.mjs "$lab/baseline.json" "$lab/repeat.json"
```

Expect `host-repeat` and exit 0. Both legacy runs show 9 instead of 12 at event 5 and recover at event 6. Both fixed runs match the expected values throughout.
