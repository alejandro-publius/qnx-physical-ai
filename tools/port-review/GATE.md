# QNX Hub · Check a change with JUnit

Check that every test that passed before a change still passes afterward.

On macOS or Linux, extract the ZIP and open a terminal in the folder containing this README. Use Node.js 22.14+ and Python 3 on your PATH as `node` and `python3`. The check runs offline with no package install, SDK or board.

## Try the recorded QNX example

Run this command on its own. **BLOCK** and exit code **1** are expected.

```sh
node tools/port-review/gate.mjs set-35.xml set-61.xml
```

The total rises from 4/7 to 6/7. Three programs improve, but **LCD 1602** hides a failed close. Its clean exit is 0. After the service stops, it should exit 1. In set 61 it exits 0 even though cleanup returned −4. The test still reads 73 from the replacement service.

Check whether the repair keeps the three gains and restores the LCD.

```sh
node tools/port-review/gate.mjs set-35.xml set-61.xml --rerun set-63.xml
```

Expect **PASS**, exit **0** and all 7 earlier passes retained. For a counterexample, replace only `set-63.xml` with `set-35.xml`. This restores the LCD but drops the three gains.

## Check your own reports

Save two runs of the same suite under different filenames. With CTest, use `ctest --output-junit before.xml` in the configured build directory, then choose a new filename for each later run. Substitute your file paths below.

```sh
node tools/port-review/gate.mjs before.xml candidate.xml
node tools/port-review/gate.mjs --json before.xml candidate.xml --rerun rerun.xml
```

The second command checks a third report against every name that passed in **either** earlier run. A different name cannot replace a missing pass. Distinct class names count toward identity.

| Exit | Meaning |
| --- | --- |
| 0 | Every required name passed. Other tests can still fail or skip. |
| 1 | A required pass failed, errored, skipped or went missing. |
| 2 | Input or setup error, unsupported report, or no baseline passes. |

Use regular UTF-8 JUnit XML files with unique test identities, no namespaces or DTDs, and consistent totals. The reader supports a subset of JUnit up to 2 MiB and 5,000 cases per file. Use `--help` for syntax.

Reports stay local. Output includes test names and outcomes. Review them before sharing or posting CI logs. The gate omits captured stdout, stderr and failure text. It checks reported results only. Verify the build, source and target separately.

## Add the check to CI

Keep your existing test job. A new test can fail even when every earlier pass survives. Use a trusted baseline from the target branch and a fresh output file from a separate build of the candidate. Run both checks so you get the diagnostic even if CTest fails. From the extracted kit, set BUILD to the candidate build directory and BASELINE to the path of the earlier XML report.

```sh
set -eu
work=$(mktemp -d)
suite=0
review=0
ctest --test-dir "$BUILD" --no-tests=error --output-junit "$work/after.xml" || suite=$?
node tools/port-review/gate.mjs "$BASELINE" "$work/after.xml" || review=$?
test "$suite" -eq 0 && test "$review" -eq 0
```

Keep the gate itself in a trusted checkout. Use one stable runner and target per baseline. Record the source revision, test commands, fixture versions and guest image with your reports.

## Example credits

Hub converted QNX OS 8.0.0 x86_64 recordings from QEMU with simulated I²C into these three reports. They cover the [BlackBerry QNX Raspberry Pi samples][samples] with local caller edits and changes from [Mohit242-bit’s PR #3][pr3] and [alejandro-publius’s PR #13][pr13]. The ZIP contains Hub code under the MIT license in LICENSE and the reports. It contains no QNX binary or upstream sample source.

[samples]: https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba
[pr3]: https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3
[pr13]: https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13
