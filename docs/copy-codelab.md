# Fix a copied QNX I²C library without overwriting a local edit

**5–8 minutes · Offline · macOS or Linux**

A QNX resource manager exits while an LCD client still has the bus open. The client returns success. Can you tell the next developer which files to patch and which results they can trust?

You’ll reconstruct a five-file layout from public Git hashes, generate a patch, then change the LCD caller and see Hub withhold its result. All edits stay in a temporary folder. No downstream code is downloaded or run.

Start in the QNX Hub repository root or the extracted seven-sample kit. Use one Bash session with Git and Node.js 22.14 or newer. The commands were checked with Node.js 26.0.0 and Git 2.39.5. The archived tests used **QNX OS 8.0.0 x86_64 in QEMU**, a virtual I²C service and QNX SDP 8.0 `qcc -Vgcc_ntox86_64` with GCC 12.2.0. You need no board or SDK for this review.

## 1. Reconstruct the copy

The [public sample tree at `1f5c4e8`](https://github.com/Tarangrana/cosc3407-fire-evac-qnx/tree/1f5c4e81a93d8c090f189af2e93049653169e5dc/hardware-component-samples) contains five files identical to the [pinned QNX sources](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). The [manifest](reuse.json) records their individual Git blob IDs. Recreate just those paths using Hub’s bundled sources. Keep a second copy for the local edit.

~~~sh
kit=twins/bench/i2c
if [ -f checkout/check.mjs ]; then kit=.; fi
lab=$(mktemp -d)
node "$kit/checkout/check.mjs" init original "$lab/original"
project="$lab/project"
samples=hardware-component-samples
mkdir -p "$project/$samples"
for dir in common lcd-1602 light-sensor-bh-1750 temp-humidity-sht3x
do
  cp -R "$lab/original/$dir" "$project/$samples/"
done
cp -R "$project" "$lab/edited"
git hash-object --no-filters "$project/$samples/common/rpi_i2c/rpi_i2c.c"
~~~

The library ID should be `649edff939997baffec5324f7068b7a55e2a32e5`. The other four files are the public header and the LCD, light and temperature clients.

## 2. Check the proposal before applying it

~~~sh
node scripts/check-copies.mjs "$project" --patch "$lab/fix.patch"
git -C "$project" apply --stat "$lab/fix.patch"
git -C "$project" apply --check "$lab/fix.patch"
git -C "$project" apply "$lab/fix.patch"
~~~

Expect **one library, three exact clients, four files changed**. The header is an input to the match. It needs no edit. The patch combines the recovery changes from [the I²C portion of PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3), cleanup status from [PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) and three caller changes.

## 3. Find the caller still hiding the error

Place those five files over a fresh **seven-sample reference tree**. This deliberately keeps six other inputs from the original QNX checkout so the reviewer can assess the shared library’s effect on every sample.

~~~sh
cp -R "$lab/original" "$lab/repaired"
cp -R "$project/$samples/." "$lab/repaired/"
node scripts/review-patch.mjs "$lab/repaired" --base "$lab/original"
~~~

The archive matches all seven builds. All seven recover, yet only **six report the failed close**. Find the PCA9685 row. Its wrapper was outside the five-file copy, so it still ignores the result. The default review checks for regressions and can leave existing failures unresolved.

## 4. Read the QNX evidence

~~~sh
node "$kit/recovery/verify.mjs"
awk '($1 == 0 || $1 == 47) && $4 == "APP" && $5 == 2' "$kit/recovery/apps.txt"
~~~

The first column identifies the edit combination. The third distinguishes a clean close (`0`) from a service exit (`1`). The LCD made 7,794 requests in each row. Compare the two service exits.

| Edit combination | Cleanup return | Process exit | Follow-up read |
| --- | ---: | ---: | --- |
| 0 · Original | 0 | 0 | Skipped |
| 47 · Library and three callers | −4 | 1 | 73 |

Both runs saw close error 9. In the original run another thread found the mutex busy and the stale descriptor remained, so the harness skipped the read. In the repaired run the mutex was free and the stale descriptor was gone. The harness read 73 from the replacement service. The nonzero exit tells the supervisor about the earlier failure.

## 5. Protect the edited LCD

Add a comment to the untouched copy. Predict which callers the scanner will include.

~~~sh
lcd=lcd-1602/c/src/lcd-1602.c
printf '\n/* local change */\n' >> "$lab/edited/$samples/$lcd"
node scripts/check-copies.mjs "$lab/edited" --patch "$lab/partial.patch"
git -C "$lab/edited" apply --stat "$lab/partial.patch"
git -C "$lab/edited" apply --check "$lab/partial.patch"
git -C "$lab/edited" apply "$lab/partial.patch"
cp -R "$lab/original" "$lab/partial"
cp -R "$lab/edited/$samples/." "$lab/partial/"
review_exit=0
node scripts/review-patch.mjs "$lab/partial" --base "$lab/original" || review_exit=$?
test "$review_exit" -eq 1
~~~

The partial patch changes only the library and the other two callers. The review intentionally exits **1** and marks the LCD **Unknown in archive**. Six builds still match. For the LCD, the library, header and caller must all match a recorded build. A comment changes the caller’s hash even if it leaves behavior intact. A new target run is needed to establish the result for that revision.

## 6. Finish the reference repair

Return to the clean, complete reference. Generate a proposal with the missing wrapper in scope. Compare it with the six-pass tree under the stricter policy.

~~~sh
node scripts/check-copies.mjs "$lab/original" --patch "$lab/all.patch"
git -C "$lab/original" apply --check "$lab/all.patch"
node scripts/review-patch.mjs "$lab/all.patch" --base "$lab/repaired" --strict
~~~

Look for **6 → 7** and **1 of 7** affected. Only the PCA9685 input set changed. The edited LCD remains untouched in `$lab/edited`.

These results describe Hub’s pinned builds. [The downstream references](reuse.md) also describe separate QNX, macOS and Linux tests of three callers. For a project of your own, start with `node scripts/check-copies.mjs DIRECTORY` to preview the matches without writing a patch.
