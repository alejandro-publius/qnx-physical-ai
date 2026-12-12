# Test the original and patched samples together

Use two builds on the same machine to see whether a source change fixes the recorded fault while preserving other behavior. Both builds use the same virtual devices and inputs. The second build applies the [reviewable patches](../lab/changes) in temporary directories. The samples checkout is unchanged.

## Run both builds locally

From the Hub root, set `samples` to the [pinned checkout](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). Use the [single runner prerequisites](studio-runner.md) plus Git on the build host. Run each command only after the previous one succeeds.

```sh
lab=$(mktemp -d)
node scripts/studio-pairs.mjs build "$samples" host "$lab/kit" > "$lab/build.json"
(cd "$lab/kit/original" && sh run.sh) > "$lab/original.txt"
(cd "$lab/kit/patched" && sh run.sh) > "$lab/patched.txt"
original=$(awk '$1 == "resultsSha256" {print $2}' "$lab/original.txt")
patched=$(awk '$1 == "resultsSha256" {print $2}' "$lab/patched.txt")
node scripts/studio-pairs.mjs verify "$lab/build.json" \
  "$lab/kit/original/results" "$original" \
  "$lab/kit/patched/results" "$patched" > "$lab/pair.json"
```

The two console logs contain different kinds of digests. Each `buildSha256` identifies the prepared programs and runner. Each `resultsSha256` covers that run’s output. The verifier reads the build digests from `build.json` and takes the two results digests from the command line, original first.

## Run on one QNX target

Use the [QNX OS 8 build and target requirements](studio-runner.md#build-for-qnx-os-8). Choose `x86_64` or `aarch64le` on the Linux build host.

```sh
lab=$(mktemp -d)
target=x86_64
node scripts/studio-pairs.mjs build "$samples" "$target" "$lab/kit" > "$lab/build.json"
cat "$lab/build.json"
```

Keep `build.json` on the build host. Its `qnx-hub/studio-pair-build-v1` receipt records the selected target and sample revision. The `original` and `patched` entries each contain `target`, `buildSha256` and `sourceSha256`. The destination must be new.

1. Transfer `kit/original` and `kit/patched` to the same target. Keep each directory intact and preserve executable bits. Neither should have a `results` directory yet.
2. From the target’s `kit` directory run `(cd original && sh run.sh)` and then `(cd patched && sh run.sh)`. For each run, compare the printed `buildSha256` with the corresponding value in `build.json`. Record each final `resultsSha256` with its version label.
3. Return the two `results` directories separately as `$lab/original-results` and `$lab/patched-results`. Keep logs outside them. Replace both digest placeholders below with the matching console values.

```sh
original=REPLACE_WITH_ORIGINAL_RESULTS_SHA256
patched=REPLACE_WITH_PATCHED_RESULTS_SHA256
node scripts/studio-pairs.mjs verify "$lab/build.json" \
  "$lab/original-results" "$original" \
  "$lab/patched-results" "$patched" > "$lab/pair.json"
```

The two runs must report the same operating system, release and processor. Matching platform labels do not establish that two captures came from the same physical machine.

## Interpret the pair

Open `$lab/pair.json` and inspect `status` and `devices`. For each device the verifier first compares the original run with the saved host recording. It then checks that the patch produced the expected changes and preserved the controls. A failed device includes a `reason` identifying which check failed.

| Observation | Original | Patched | Controls |
| --- | ---: | ---: | ---: |
| [Damaged sensor frames accepted](studio-climate.md) | 48 of 48 | 0 of 48 | 7 |
| [Failed LED chase writes with a successful exit](studio-matrix.md) | 16 of 16 | 0 of 16 | 16 |
| [Keys repeated after one failed release read](studio-keypad.md) | 8 of 16 | 0 of 16 | 153 |
| [Light meter failures without cleanup after opening the bus](studio-light.md) | 5 of 5 | 0 of 5 | 6 |

| Exit from `verify` | Meaning |
| --- | --- |
| 0 | The observed changes and controls match the expectations. |
| 1 | The observations disagree with the expectations. Inspect `pair.json`. |
| 2 | The pair could not be verified. Check the setup, platform, build JSON, result directories and digest order. |

The denominator is specific to each patch. For example, the light meter patch calls cleanup on failure. It leaves the byte-order behavior unchanged. These runs measure software behavior with virtual I/O. They cannot establish real bus error rates or hardware timing.
