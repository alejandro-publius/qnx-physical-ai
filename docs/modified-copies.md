# Check a fix against a modified I²C library

A copied driver can change enough to lose its original file identity while keeping the same failure. In three public projects, the functions that open, close and clean up the bus still match the [sample at 4d3db29](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/rpi_i2c.c). When close fails, the cleanup function discards the error. A fourth project uses a different implementation.

## Preview the change

Use Node.js 22.14 or later and Git, from the full Hub source folder. Start with a local checkout of a revision below. For this example, replace the path with the root of the pinned Q-eHack checkout. Choose a fresh output filename.

~~~sh
project=/path/to/Q-eHack-2026-Finale
input="$project/version2/src/lib_i2c.c"
node scripts/compare-copies.mjs "$input"
node scripts/plan-variant.mjs "$input" --patch proposed.patch &&
  git -C "$project" apply --check - < proposed.patch
~~~

Inspect the proposed diff in your editor. The last command checks whether the patch would apply. It leaves the downstream checkout unchanged. A successful check covers a single source file. Check the actual caller, includes, build flags and target behavior before proposing a change.

## What changed between the copies

| Source at the tested revision | Local differences | Result |
| --- | --- | --- |
| [uOttaHack](https://github.com/Joshua-Deering/uOttaHack/blob/abd8f0deb1ba5af1c687e32211310cfc78b26f94/rpi_i2c/rpi_i2c.c#L280-L292) | The code adds casts for allocation results. The [console exit path](https://github.com/Joshua-Deering/uOttaHack/blob/abd8f0deb1ba5af1c687e32211310cfc78b26f94/uOttaHack.cpp#L210-L226) still discards cleanup status. | The proposal preserves the casts. The caller still needs review. |
| [Q-eHack](https://github.com/pavanracharya/Q-eHack-2026-Finale/blob/6ce3f067840794c652079a5c12179d345bc493d7/version2/src/lib_i2c.c#L280-L292) | The file has a new name and a different header path. Its [build](https://github.com/pavanracharya/Q-eHack-2026-Finale/blob/6ce3f067840794c652079a5c12179d345bc493d7/version2/Makefile#L46-L53) includes the library. | The proposal preserves the include. The comparison leaves cleanup use in the app open. |
| [cuHacking](https://github.com/TASelwyn/cuHacking-2025/blob/22928216bb12d0667d4d92f199808e712e15e1c5/libs/rpi_i2c/rpi_i2c.c#L283-L295) | The file ends at the cleanup function. The unadjusted patch requires two more context lines. | Removing those two lines of context lets the same edits apply and reverse. |
| [Waterloo Robotics](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/f992eea20fd7b99ccf9576afde9cbc529501b85f/src/i2c_host.cpp#L376-L379) | This C++ adaptation forwards the [disconnect result](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/f992eea20fd7b99ccf9576afde9cbc529501b85f/src/i2c_host.cpp#L131-L146). | Hub withholds the C patch. This check leaves other recovery behavior open. |

## How to check the result

The [pins](variant-pins.json) record each Git blob ID and SHA-256. The comparison checks raw bytes before comparing the three function definitions. A changed or unfamiliar file stays unknown even if it contains a matching snippet. Add `--json` before the paths for machine-readable output. A comparison returns 0 for only whole-file or exact-routine matches, 1 for a different or unknown file and 2 for invalid input.

The [planner](../scripts/plan-variant.mjs) uses the [combined library patch](../twins/bench/i2c/recovery/pair.patch) derived from [Mohit242-bit’s lock change](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) and [the cleanup result change](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13). For the three supported downstream revisions it selects the pinned destination, checks and applies the diff in a temporary folder, verifies the full result against a separate SHA-256, then reverses the change and compares every byte. Only then does it emit a proposal. It refuses an existing output path. It never compiles or uploads the supplied source.

These are source-level checks. They establish neither runtime behavior in these four projects nor adoption by their authors. The [three callers tested on the Mac](../twins/bench/field/protocol.md) come from a different repository. The [seven QNX samples](../twins/bench/i2c/recovery/README.md) have their own guest recordings.
