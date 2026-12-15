# Replay or run the QNX library probes

## Replay the December 14, 2026 run

One QEMU guest running **QNX OS 8.0.0 on x86_64** matched 12 cases across four libraries. The separate control committed one event on retry and ignored a duplicate.

| Guest library | Cases matched | Observed behavior |
| --- | --- | --- |
| SQLite 3.50.4 | 4 | Rollback removed the incomplete event. Retry and redelivery left one complete record. |
| zlib 1.2.13 | 3 | The consumer released 18 bytes from the complete stream and zero from either damaged batch. |
| libcurl 8.8.0 | 3 | Relative, root and parent paths resolved in memory without network traffic. |
| libpng 1.6.58 | 2 | Checking the final chunk let six pixels reach the frame buffer for the valid image and zero for the truncated image. |

From the full Hub source directory, use Node.js 22.14 or later. Replay needs no SDK, compiler or VM.

~~~sh
node ports/guest/recording.mjs
~~~

Replay checks [build.tsv](recording/build.tsv) and the [sanitized transcript](recording/transcript.txt) from `HUB-BEGIN` through `HUB-END` against the current probe sources and expected cases. It reads recorded output without executing the probes. See the [version comparison](../../docs/open-source-libraries.md) for the separate Mac run and QNX 8.0.3 package listings. This run covers Hub’s probes in QEMU. It provides no measurements for physical boards or downstream applications.

## Collect one boot

For a fresh run, use a trusted Hub checkout on a Mac with Node.js 22.14 or later, the local Mac-QNX launcher, its installed QNX SDP 8 volume and its two prebuilt runner images. Set `MAC_QNX` to the absolute path to that installation. The adapter uses the SDK's installed headers and libraries. The build container and guest run offline.

From the Hub root, create a fresh private directory outside the checkout.

~~~sh
export MAC_QNX=/absolute/path/to/Mac-QNX
job=$(mktemp -d "${TMPDIR:-/tmp}/hub-ports.XXXXXXXX")
node ports/guest/check.mjs stage "$job" &&
  bash ports/guest/mac.sh "$job" &&
  node ports/guest/check.mjs verify "$job"
~~~

Keep `$job` private. Choose a durable directory if you need to retain the run. The shell adapter leaves build diagnostics and raw console logs in that directory. Executables and boot images stay on the disposable VM volume. Staging and verification alone require only Node.js. Neither starts a VM or executes job contents.

## Interpret the result

| Verify exit | Meaning |
| --- | --- |
| 0 | The control and all four libraries produced complete matching reports. |
| 2 | The control and every built probe matched. At least one library was unavailable. |
| 1 | Verification failed. Check the inputs, build, serial log or saved results before relying on this run. |

The control has no external library dependency. A control-only run verifies **zero of four** libraries. For each unavailable library, `results/summary.json` records the build reason. Inspect `build.log` locally to distinguish a missing header, library or runtime dependency from a compile failure. Resolve the issue in the target SDK and repeat with a fresh job.

Open **Explore libraries → Check results** for the recorded QNX run, or **Try Mac results** for the host run. To compare a fresh boot, choose QNX x86_64 and import the `.txt` files in `results/` together, including the control. Select **Download review** for a Markdown summary. Keep the rest of the job private.

For one library, open `results/<id>.txt` with **Check result** on its page. Each [downloadable test kit](../../docs/open-source-libraries.md#reproduce-a-library-test) also includes the guest and Mac reports in `ports/<id>/qnx.txt` and `ports/<id>/host.txt`. To check a new SQLite report from the command line, run the following from the Hub root.

~~~sh
node ports/check.mjs sqlite --verify "$job/results/sqlite.txt" --require qnx-x86_64
~~~

Rerun `node ports/guest/check.mjs verify "$job"` from the same checkout to compare the saved outputs byte for byte. This reads the original stage, manifest and serial log again. It never replaces existing results. Keep the entire job for this check.

## What verification covers

- Staging copies the runner and probe for each ID, records their combined source SHA-256 and creates a fresh 128-bit boot nonce.
- The verifier requires one ordered build record for each of `control`, `sqlite`, `zlib`, `curl` and `libpng`. A built row must report a distinct executable SHA-256. An unavailable row must state a known reason.
- The nonce must match a single complete serial section. Every built probe must exit successfully and report this source revision, the same QNX 8.0 release and machine, an x86_64 binary, its own identity and every expected case in order.
- The summary records SHA-256 digests of the original build manifest and serial log, each source pair, the reported executable and each extracted report. Only the report lines are exported, with LF endings.

These checks detect inconsistencies. The verifier has no executable to rehash and cannot authenticate a machine, an operator or a particular dependency package. For a decision about a deployment, repeat the probes in a trusted environment with the intended libraries.
