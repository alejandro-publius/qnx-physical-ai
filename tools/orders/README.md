# Does patch order change the rebuild plan?

**All 720 orders gave the same answer.** Across six reviews of seven QNX Raspberry Pi samples, exact input matching selected **18 of 42** candidate builds. The remaining **24 (57%)** were eligible for reuse. Checking only the caller file would have missed all seven newly passing programs in 240 orders.

## Reproduce it

Open the extracted `QNX-Hub` source root with Node.js 22.14+ and Git.

```sh
node tools/orders/order-audit.mjs --check
```

The command reconstructs all revisions from bundled files, recomputes the report and checks it against [report.json](report.json). It exits nonzero on a mismatch. Omit `--check` for the summary alone or use `--json` for the full recalculation. The [script](order-audit.mjs) runs locally with Git in temporary directories. It needs no SDK, network, C compiler or running guest.

## What changed

Two fixes affect the shared I²C library. One returns a cleanup error. The other releases the mutex and clears the descriptor. Each affects all seven programs. The LCD, BH1750, SHT3x and PCA9685 fixes each affect one program. That gives 7 + 7 + 1 + 1 + 1 + 1 = 18 selected builds, wherever the edits fall. The initial seven baseline builds are excluded.

The caller-only control compares the main C file and ignores the library, headers and wrapper. Every order would carry over 14 stale observations out of 76 proposed reuses. Each shared change alters all seven failed-close observations. The number of missed passes depends on when the second library fix arrives.

| Position of the second library fix | Programs newly passing at that step | Orders where the caller-only rule misses those passes |
| ---: | ---: | ---: |
| 2 | 3 | 48 |
| 3 | 4 | 96 |
| 4 | 5 | 144 |
| 5 | 6 | 192 |
| 6 | 7 | 240 |

For the worst case, return the cleanup error, repair the four callers, then release the lock and clear the descriptor. The final change touches no caller files. All seven programs gain a passing result. The exact-input planner selects all seven for a rebuild. The caller-only rule selects none.

## How the counts were checked

1. **64 revisions.** Each of the six edit groups can be present or absent. The audit reconstructs the intended source set from pinned sample commit `4d3db29` for each combination. It verifies 896 full-sweep observations against the source hashes, build numbers and corresponding pairs from the separate focused QNX recording. Each program has a clean close and a failed close.
2. **192 distinct changes.** For each edit, 32 revisions lack it. The audit invokes the same `assessImpact` planner as the patch reviewer on each of those 192 additions once. The planner sees only the preceding revision’s seven recorded builds. Reuse requires the same program ID and SHA-256 hashes of every tracked dependency under the fixed harness.
3. **768 proposed build reuses.** All **1,536** proposed row reuses matched the full transcript field for field. The caller-only control proposed 2,432 row reuses, of which **448** were stale. Each comparison uses the actual preceding observation, so a mistake cannot propagate to later reviews. Repeated comparisons can refer to the same archived observation.
4. **720 orders.** The script enumerates all permutations through the same 192 changes. The report includes each transition, ranges across orders and an example for each missed-pass count. Its group numbers identify the edits. Adding the numbers of the applied groups gives the recorded revision number.

The 720 orders share the same evidence. They are paths through the recorded source combinations, without testing whether literal patch files apply in arbitrary order. The QNX OS 8.0.0 x86_64 recordings used QEMU and a virtual I²C service. This audit runs no new builds or guests and measures no elapsed time. Its reuse rate describes these six edits and these checks. To run the separate six-step host comparison, use `node scripts/impact-trial.mjs` from the source root.
