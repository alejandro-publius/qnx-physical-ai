# Run an Exchange pack on a host or in CI

Run every item in a reviewed [Exchange project](exchange.md) from one command. Use the Hub checkout on macOS or Linux with Node.js 22.14+, Bash and `cc` for C11. The runner makes no network requests, installs nothing and keeps build files in temporary directories. Output goes to stdout.

## Try six inputs together

```sh
lab=$(mktemp -d)
node scripts/run-pack.mjs --example > "$lab/delays.pack.json"
node scripts/run-pack.mjs "$lab/delays.pack.json" > "$lab/results.json"
node -e 'for (const row of require(process.argv[1]).results) console.log(row.status, row.name, row.message)' "$lab/results.json"
```

You can open the generated pack in **Exchange** to inspect or remix the inputs. The example is deterministic for this checkout. Fresh measurements and timestamps will vary.

| Input | What to look for in the example |
| --- | --- |
| POSIX baseline | Real host checks of clock, mutex, pipe and shared mappings. |
| Replay case | Both original C receivers drop from 12 to 9 at event 5. Both fixes keep 12 and then advance to 13. |
| Casebook release | A stale announcement at event 3 sends both original displays back to platform 8. The fixes keep platform 4. |
| Display model | Segment G stuck off makes 0008 appear as 0000. The next count matches. |
| Scheduling model | With priority inheritance the control task finishes at 7 instead of 12, meeting its deadline at 9. |
| Conveyor model | FIFO misroutes two parcels. Matching by parcel ID delivers all eight correctly. |

The expected result is three passed host checks and three model observations. The example uses deliberately delayed messages and injected faults.

## Use a received pack

Keep the complete pack checksum in a trusted CI setting. The value for `--sha256` is the **pack checksum** shown in Exchange. It covers validated fields and ordered items, so changing indentation leaves it unchanged. Verify the expected value independently of the incoming file. A sender can recompute hashes after changing inputs.

```sh
node scripts/run-pack.mjs incoming.pack.json --sha256 "${PACK_SHA256:?}" --junit > results.xml
```

Omit `--junit` to write JSON instead. Each command performs a fresh run. Preserve the process exit code and collect the result even on failure. Avoid piping through another command that masks the exit status.

| Exit | JSON status | CI interpretation |
| --- | --- | --- |
| 0 | `pass` | At least one measured check ran. All required host checks passed. |
| 0 | `observed` | Only models or saved recordings were evaluated. There are no fresh measured checks. |
| 1 | `fail` | A probe failed, a p99 budget was exceeded or a fixed display disagreed with the oracle. |
| 2 | `incomplete` | A required recipe needs QNX, a launch failed or an item could not finish. Other items still run. |
| 2 | No report | Invalid arguments, input, checksum or file. Read stderr. No items started. |

A JUnit test case represents one input. A measured failure appears as a failure, an incomplete item as an error, and a model or recording observation as skipped with a summary. Each case includes its JSON result in `system-out`. Some CI viewers hide skipped output. Use JSON for the full comparisons. Incomplete status takes precedence over a failure elsewhere.

## What the runner checks

The [shared reader](../web/pack.mjs) validates the entire pack before execution. It requires the pack format, up to 24 items and 256 KiB. A loose case or recipe must first be added to an Exchange pack. JSON input cannot select a program, shell command, source path or SSH destination.

- Recipes run the fixed host probes against the supplied ordered steps, sample count and p99 budgets. Inspect `report.results` for individual checks and timings. Any recipe containing `ipc` or `pulse` is left entirely unexecuted with reason `requires-qnx`. See the [target campaign](target-check.md) for the pinned native checks, or [install a custom workflow](runner.md).
- Replay and Casebook items each launch both host C receivers in legacy and fixed modes. A legacy mismatch is an observation. Both fixed receivers must match the oracle on every event. The four reports under `pairs.scoreboard` and `pairs.platform` include digests, inputs and recorded outputs. These example programs use POSIX pipes.
- [Hardware lab](studio.md) cases use the pinned host recordings. A light meter case combines those recordings with a model of the selected value and threshold. Run `node scripts/run-pack.mjs packs/virtual-hardware.json` for four observations. Use the [paired builds](studio-pairs.md) to compile and test the C changes.
- The display model compares predicted visible digits with the counter for a complete sweep. Check `summary` and `firstDifference`. The scheduler reports all three jobs and missed deadlines for `baseline` and `changed`. It changes mutex inheritance or the first job’s priority according to the experiment. The conveyor evaluates `fifo` and `tracked` with identical delays and records wrong or held parcels under `exceptions`.

These models predict logical behavior using idealized segment masks, a single CPU with one shared mutex, and fixed conveyor geometry. They do not measure a physical device, trace the QNX scheduler or execute an application supplied by the pack author. Keep sensitive timing, scenario and project data private when publishing CI logs.
