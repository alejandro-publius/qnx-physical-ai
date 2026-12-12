# Run the four original samples on one machine

Use this path to compare the [Hardware lab](studio.md) recordings with a new run of the same C samples. To test a source change on the same machine, use [paired builds](studio-pairs.md).

The runner builds four executables with virtual I²C, SPI and GPIO. A matching run can reproduce the same device faults as the reference. No sensor, display or keypad is required.

## Try it on the host

From the Hub checkout, set `samples` to the root of [the public samples at the pinned revision](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). Use macOS or Linux with Node.js 22.14+, a C11 compiler named `cc`, a POSIX shell and a SHA-256 utility. The example uses `awk` on the host to read the console log.

```sh
lab=$(mktemp -d)
target=host
node scripts/studio.mjs build "$samples" "$target" "$lab/kit" > "$lab/build.json"
(cd "$lab/kit" && sh run.sh) > "$lab/console.txt"
cat "$lab/console.txt"
build=$(node -p 'require(process.argv[1]).buildSha256' "$lab/build.json")
results=$(awk '$1 == "resultsSha256" {print $2}' "$lab/console.txt")
node scripts/studio.mjs verify "$target" "$lab/kit/results" "$build" "$results" > "$lab/verified.json"
node scripts/studio.mjs compare "$lab/verified.json" > "$lab/comparison.json"
node -p 'require(process.argv[1]).equal' "$lab/comparison.json"
```

The last command prints `true` when every recorded observation matches. Keep `$lab` to inspect the reports. If any command fails, check its diagnostic before continuing. Each run needs a fresh writable copy without a `results` directory.

## Build for QNX OS 8

Use a Linux build host with a licensed QNX SDP 8 environment loaded, including `QNX_HOST`, `QNX_TARGET` and `qcc` on the path. Select the target that matches the booted guest or board. Check [the QNX compiler options](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html) against the variants installed on the build host.

| Target argument | Compiler requested by Hub | Processor names accepted by the runner |
| --- | --- | --- |
| `x86_64` | `qcc -Vgcc_ntox86_64` | `x86_64`, `amd64` |
| `aarch64le` | `qcc -Vgcc_ntoaarch64le` | `aarch64le`, `aarch64`, `arm64` |

```sh
target=x86_64
lab=$(mktemp -d)
node scripts/studio.mjs build "$samples" "$target" "$lab/kit" > "$lab/build.json"
cat "$lab/build.json"
```

The destination must be new. The [builder](../lib/studio-runner.mjs) checks the pinned inputs, compiles in temporary directories and checks the QNX executable headers. It leaves execution to the target operator. Keep `build.json` on the build host with the Hub revision used to prepare it.

1. Copy the entire `kit` directory to a writable location on the target that permits execution. Preserve bytes, filenames and executable bits. The target needs `sh`, `uname`, `mkdir` and one of `sha256sum`, `shasum` or `openssl`. It can run without Node.js, a compiler or a connection to Hub.
2. From inside that directory run `sh run.sh` without arguments. The script checks the reported OS, release and processor, verifies the program files against `SHA256SUMS`, then runs the four studies. Compare the printed `buildSha256` with the value in your saved build JSON. Keep the final `resultsSha256` separately from the returned files.
3. Copy the complete `results` directory back as `$lab/results`. Keep logs and reports outside this directory. Set `results` below to the 64-character digest from the target console.

```sh
build=$(node -p 'require(process.argv[1]).buildSha256' "$lab/build.json")
results=REPLACE_WITH_TARGET_RESULTS_SHA256
node scripts/studio.mjs verify "$target" "$lab/results" "$build" "$results" > "$lab/verified.json"
node scripts/studio.mjs compare "$lab/verified.json" > "$lab/comparison.json"
```

## Read the verdict

`verify` expects seven files in `results`. They are `SHA256SUMS`, `build.sha256`, `system.txt`, `climate.json`, `keypad.json`, `matrix.json` and `light.json`. It recomputes both manifest digests, checks the runner against the selected target and sources, and validates the reported platform and JSON structure.

The resulting `verified.json` can contain observations that differ from the host recordings. Open it in the [comparison panel](studio-compare.md) to inspect the first difference for each device.

| Exit from `compare` | Meaning |
| --- | --- |
| 0 | All four studies match the recorded host results. |
| 1 | At least one observation differs. The comparison JSON identifies the difference. |
| 2 | The command could not compare the inputs. Check the arguments, source identity or input format. |

A verification error exits 2. Check for a mismatched build, a partial transfer or extra files before retrying. Keep the original digests from the build host and target console. Matching digests can detect file changes, but they cannot authenticate the machine or establish that the virtual inputs reflect physical hardware.
