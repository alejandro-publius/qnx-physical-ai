# Catch a missed error on QNX 8.0 and keep the test

**Time** · 5 minutes for the recorded QNX run and a fresh host check. You will identify the layer that loses an error, repair its return path and bring a test result into another copy of Hub.

Use a browser, Node.js 22.14+, Git, Bash and a C11 compiler named cc on macOS or Linux. The replay works offline. Run commands from the extracted QNX Hub folder.

## 1. Predict the process exit

Open **QNX-Hub-Review.html**. Use the view menu beside **QNX Hub** to choose **Wrapper** and select **QNX 8**, **OS descriptor**, **Forced error** and the **PCA9685 controller** row under **Library + apps**. The OS reports EBADF and the library returns −4. What is visible to a supervisor that only checks the process exit?

The answer is 0. The [wrapper](../twins/bench/i2c/sources/pca9685.c#L110-L120) calls cleanup but returns no value. The [application](../twins/bench/i2c/sources/servo.c#L134-L138) then returns success. A test ending at the library would miss this.

## 2. Read the guest record

~~~sh
node twins/bench/i2c/recording.mjs
grep ' 8 os failed ' twins/bench/i2c/qnx.txt
~~~

Find the rows starting with `direct` and `checked`. The last three numbers are the cleanup result, the return from the application and the independently observed process exit. The values change from **−4, 0, 0** to **−4, 1, 1**.

Select **View wrapper fix** and expand **wrapper.patch**. The new entry point exposes the cleanup status while retaining the old interface. Switch to **Clean control** and confirm a zero exit. The check uses a private descriptor in a QNX guest with a simulated bus. [Rebuild the probes for QNX 8](../twins/bench/i2c/README.md#qnx-8-guest-path) if you have SDP 8 and a test guest.

## 3. Take the test into a separate folder

Select **Download kit**. Extract the ZIP file into an empty directory and open a terminal there.

~~~sh
node keep.mjs --demo
~~~

The runner builds the affected C programs. Each revision runs 14 fault checks and 14 successful controls. The direct edits miss two errors, the checked wrapper reports all of them, and a deliberate later edit misses two again. The later edit still calls the right function. Inspecting the function name alone would miss the regression.

Open a second copy of `QNX-Hub-Review.html` and choose **Wrapper**. Under **Check for regressions**, select **Open report** and choose `review.json` from the extracted kit. It should show **Fail → Pass → Fail**. This is a local exercise, and the later edit only ran on the host.

## 4. Check a real source tree

The [saved return files](checkouts) cover the selected upstream files without the separate PR #3 changes. Try opening `upstream.json`, `direct.json` and `fixed.json` one at a time. They show 0, 12 and 14 reported faults, with 14 clean controls on each revision.

To repeat that check independently, start from the Hub root with a new temporary workspace. Downloading the public sample requires network access. Inspect the pinned sample code before compiling it. Do not run unfamiliar checkouts on a trusted build host.

~~~sh
kit="$PWD/twins/bench/i2c"
work=$(mktemp -d)
git clone https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples.git "$work/samples"
git -C "$work/samples" checkout --detach 4d3db29046f3a732508f976bcb94970326838aba
mkdir "$work/before" "$work/direct" "$work/fixed"
(cd "$work/before" && node "$kit/keep.mjs" --check "$work/samples")
~~~

The first command that runs the check **should exit 1**. The original code loses the error. Apply the edits only inside that disposable checkout.

~~~sh
git -C "$work/samples" apply "$kit/cleanup.patch" "$kit/clients.patch"
(cd "$work/direct" && node "$kit/keep.mjs" --check "$work/samples")
~~~

Expect exit 1 again. The controller still misses both forced errors. Add the checked wrapper.

~~~sh
git -C "$work/samples" apply "$kit/wrapper.patch"
(cd "$work/fixed" && node "$kit/keep.mjs" --check "$work/samples")
~~~

The final check should exit 0. Exit 2 means the run could not be evaluated. The runner requires the pinned layout and helper signatures. It works on the seven selected sample programs.

## 5. Hand the change back

Return the report with the exact revision and patch. Compare the source digest with a local rerun before accepting it. The digest names the 11 selected inputs. It does not identify the person who ran the code. Add the same `--check` invocation to CI on trusted revisions, in a new output directory each time.

**Extension.** Choose **Pulse trace** in the view menu. At step 15 a late pulse is mistaken for a warning on a newer request. Try releasing the tag at receipt, then holding it through the check. At step 19, verify that the genuine warning survives. [Inspect the native probe and QNX kernel events](../trace/README.md).
