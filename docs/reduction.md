# Reduce a reconnect failure

The sample scoreboard trace contains eight messages. Retaining original events **4, 5 and 6** gives the shortest replay with the same first failure and recovery.

| Original event | Incoming message | Legacy display | Fixed display |
| --- | --- | ---: | ---: |
| 4 | Session 2, sequence 2 | 12 | 12 |
| 5 | Delayed session 1, sequence 3 | 9 | 12 |
| 6 | Session 2, sequence 3 | 13 | 13 |

Event 5 becomes event 2 in the reduced trace. The original numbers let a maintainer find the corresponding messages in the full recording.

## Try the sample

From the Hub directory, run this with Node 22.14 or later. Both functions also work in a browser with ES modules.

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { reduceCase, simulatePair } from './replay/reduce.mjs';
const input = JSON.parse(readFileSync('replay/late-score.json', 'utf8'));
const result = reduceCase(input);
console.log(result);
console.log(simulatePair(result.scenario));
JS
```

Use `result.scenario` as a normal replay case. A shortened case receives the suffix `-min`, trimming the base ID to fit the 48-character limit. Running the reducer again on that case preserves its ID and events. A trace with no visible failure raises an error.

## What counts as the same failure?

- The first disagreement must occur at the same original message. Both the stale value and the correct value must match the original pair.
- Recovery requires a revision newer than every preceding revision. Both displays must accept it and at least one must visibly change. The reducer preserves the first such message after the error and which displays visibly changed. If no such update exists, `recovery` is `null` and the reduced trace ends at the failure.
- A delayed message can make the two numbers agree by chance. For example, after 9 replaces 12, another stale message showing 12 can hide the problem. If the next healthy update sends 9, both displays should visibly move to 9. Deleting the stale 12 would leave the legacy display unchanged at 9 and hide part of that recovery.

The result preserves event order and payloads. It can discard later faults or intermediate changes. `kept`, `removed` and `recovery` refer to the original input, counting from one.

## Why the minimum is exact

Each display's last accepted event fixes its current generation, sequence and value. After each input prefix, the reducer tries keeping or skipping the next message, enforcing the failure and recovery constraints as it goes. Two surviving paths with the same pair of last accepted events have identical choices for the rest of the trace. Keeping the shorter one therefore preserves an optimal solution. The search stops after the final required message. Several equally short answers can exist.

`checks` counts attempted keep transitions. At step `i` each display has at most `i` possible prior states including the initial state. This bounds the search by the sum of squares from 1 through 64, or 89,440 checks. A final replay checks the signature again using visible outputs and the maximum revision seen.

## Verify the result

Run `node --test tests/reduce.test.mjs` to compare against exhaustive enumeration on small seeded traces and exercise both C consumers in legacy and fixed modes on the host. The reducer itself simulates display values. Establishing target behavior or timing requires separate measurements on that target.
