# Project review

Open **Workflows → Project review** in the local Hub or generate the same experiment as one portable HTML file. Run from this checkout on a host with Node.js 22.14+ and a C11 compiler. Save to a fresh path.

```sh
node scripts/demo.mjs --review --out qnx-review.html
```

Open the file in a modern browser. It includes the full offline workspace. No network connection, server, credentials or installation are needed to explore it. External source links require a connection. The exported page is executable HTML, so use a trusted copy.

## What changed in the official samples?

Between [fb1f9df](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/fb1f9dfeeee15b5e1fbc0b986a141633ebe44775) and [4d3db29](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba), the [source scan](audit.md) grew from 89 to 103 eligible files. It retained 52 findings and added one for [rpi_i2c.h at line 47](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/pca9685-servo-controller/c/lib/pca9685.c#L47). These counts reflect the scanner’s supported source and build files. The other files in the repository were outside this comparison.

The new finding asks what happens if the PCA9685 controller cannot complete a bus transfer. Choose a fault in the startup sequence to replay that recording. **Save six traces** exports the observed register operations, return codes, source hashes and counts.

| Refused operation | Driver return | Transfers attempted | Cleanup calls | Bus field at return |
| --- | --- | ---: | ---: | ---: |
| None | OK | 5 | 0 | 1 |
| 1, reset channels | EIO | 1 | 0 | 1 |
| 2, 3, 4 or 5 | EIO | 5 | 1 | −1 |

The first error took the [early return](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/pca9685-servo-controller/c/lib/pca9685.c#L74). The others reached [shared cleanup](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/pca9685-servo-controller/c/lib/pca9685.c#L101). The host substitutes a byte register map, counts sleeps and simulates I/O errors. Confirm the ownership and cleanup contract on the target before drawing a defect conclusion. This experiment cannot establish a leak, hardware movement, bus timing or QNX behavior.

A separate sweep calls the public channel setter. It visits all 16 channels and 4,096 complementary pairs per channel. It checks successful writes and refused writes, for 131,072 calls, plus 240 invalid indices. The input pairs cover each 12-bit edge value. They do not cover every combination of on and off times.

## Reproduce the public comparison

From the Hub checkout, set `samples` to a separate local checkout of [QNX’s hardware samples](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples) containing both commits and the newer version of the two driver files. The scanner reads Git objects. The C study reads the two files on disk and refuses any content outside its pinned hashes.

```sh
from=fb1f9dfeeee15b5e1fbc0b986a141633ebe44775
to=4d3db29046f3a732508f976bcb94970326838aba
node scripts/audit-git.mjs "$samples" "$from" "$to"
node scripts/i2c-study.mjs "$samples" > /tmp/hub-bus-study.json
diff -u web/i2c-study.json /tmp/hub-bus-study.json
QNXHUB_I2C_SAMPLES="$samples" node --test tests/i2c.test.mjs
```

The [study](../scripts/i2c-study.mjs) builds an unchanged source file and header in a temporary directory with the [test implementation](../lab/i2c/record.c). It uses no upstream build scripts. The [CI workflow](../.github/workflows/hub-ci.yml) compares the full Git reports to the recording and reruns the driver test. The checked-in report contains observations and hashes. Upstream code stays in the separate checkout.

## Review your own change

Start with two directories. For folder or GitHub ZIP inspection in the browser alone, use **Compatibility**. To create a portable report use the command below.

```sh
node scripts/demo.mjs --before ./old --after ./new --name "Display port" --out display-review.html
```

For a Git comparison use two different full lowercase commit IDs in a local checkout. The command does not fetch remote content. It reads tracked files in the two trees and ignores working directory edits.

```sh
repo=../my-project
node scripts/demo.mjs --git "$repo" \
  --from "$(git -C "$repo" rev-parse HEAD^)" --to "$(git -C "$repo" rev-parse HEAD)" \
  --name "Display port" --out display-commits.html
```

Add any of these options to either command.

| Options | What the recipient receives |
| --- | --- |
| `--before-log old.log --after-log new.log` | Redacted [compiler diagnostics](build-log.md) with file aliases, counts, numeric locations and guidance. The raw log and build outcome are excluded. |
| `--before-csv old.csv --after-csv new.csv` | The two complete [recordings](traces.md) with the same ordered inputs. The viewer recomputes mismatches and recovery. |
| `--campaign run-directory --pin SHA256` | A verified [target-check directory](target-check.md). Supply a separately recorded manifest digest for a pinned import. The [inspector](results.md) also checks the reports when the page opens. The [field kit](field-kit.md) has a separate verification command and format. |

A review includes the title, commit IDs where available, relative paths, static findings, relevant package metadata and any selected evidence above. Inspect it before sharing. The exporter refuses existing output files. It compiles the Hub’s own host examples. It never executes the reviewed project or accepts arbitrary build commands. The sender must establish which revisions produced each attachment. A correct manifest cannot authenticate the host. For a stand-alone check of your own code path, [record its actual outputs](capture.md).
