# Find the smallest tested fix for a QNX 8 application

**About five minutes.** You maintain three PCF8591 samples. Your team also needs a PWM controller. The device close fails. Will both your library and your applications report it?

You will use recorded QNX 8 executions to choose the necessary changes, predict which program will fail when you remove one, and run the same test on another revision. Use the standalone HTML for the first four steps. To run the host check, use Node.js 22.14 or newer, Git and a C11 compiler named `cc` on macOS or Linux.

## 1. See what a restart changes

Open **QNX-Hub-Review.html** and choose **Find a fix**. Keep **Report and reconnect** and all seven samples selected. Uncheck **Unlock and clear handle**. The apps report the failure. Predict what a fresh read should do. Look at **Next read**. A different thread finds the library mutex busy, so the harness skips the read.

Choose **Restore changes**. Scroll down to **Compare cleanup and recovery** Select **PR #3**, **PR #13** and **Both** in turn. Mohit242-bit’s PR #3 allows another read. alejandro-publius’s PR #13 returns the cleanup error. Together, the error reaches the library caller and the test reads 73 from a new service.

Select **Service absent at first**. There is no handle to close. Which single change lets the next read work? Select **PR #3** to test your prediction. Return to **Service exits**.

Under **Compare an archived log**, choose **Open guest log** and select [focused.txt](../twins/bench/i2c/recovery/focused.txt). The viewer checks 88 app records against the full 896-run matrix. [The restart instructions](../twins/bench/i2c/recovery/README.md) show how to generate your own log.

## 2. Isolate reporting

Go back to the top. Choose **Report errors**, then **PCF8591**. Stay in reporting-only mode for the remaining steps. The status column for [upstream PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) reports all three failures.

Read [the original function](../twins/bench/i2c/sources/upstream.c#L280-L292). When a close fails, the function sets `status` to −4 and then returns zero. Changing the return statement to `return status;` is sufficient for these three programs. They already check the result.

## 3. Test your prediction

Keep the three programs selected and check **PCA9685 controller**. The minimum grows to two changes. Predict the outcome if the library returns −4 but the wrapper discards it.

Uncheck **PCA9685 wrapper** in the dark panel. Three of four apps now report the error. All four clean controls still pass. Under **Review test results**, expand **Show guest output for this combination**. For the controller, the last three numbers in the failed row are −4, 0, 0. Those are the library status, the application's return and the process exit.

Choose **Restore changes**. Look for −4, 1, 1. Select **View diff**. The checked wrapper makes the result available to the caller. The previous void interface remains available to existing clients.

## 4. Check what the measurement means

The source at [4d3db29](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) is the common base. Five candidate edit groups give 32 combinations. Each combination ran the seven apps twice in a QNX guest. The test first closes a valid descriptor. In a fresh process it closes an already closed descriptor and checks for EBADF. Each clean case must emit two zeroes. A failed close must produce −4 and a nonzero process exit.

QNX routes the actual device requests to a [resource manager](../twins/bench/i2c/selection/bus.c). The [client](../twins/bench/i2c/selection/client.c) reads the service's transfer count before cleanup and rejects a mismatch. The service models data. The suite shortens delays. This tests error propagation, without making claims about real sensor data or physical timing.

Why can the selector skip three changes? The other callers do not affect your four programs. It compares every recorded combination against your selection and counts edit groups. One group may span several files. Switching to **All 7** requires all five groups. Try removing just the library change.

## 5. Rerun your selection

Select **PCF8591** and add the controller again. Select **Download test kit**. Unzip into a new folder. Review the source and open a terminal in that folder.

~~~sh
node selection/check.mjs
~~~

Expect 16 host checks in scope, zero missed errors and zero broken controls. The runner builds all seven sample programs, in two close modes. It applies your policy only to your selection. Under **Test another revision**, select **Open report** and choose the new `review.json`. The report should identify combination 17 and match its 11-file digest. Opening a file in the browser never runs C.

## 6. Catch a regression before you ship

Use the same kit to check a trusted local copy of the public sample repository. The following exercise uses a temporary source tree created from the kit's pinned sources. It leaves your checkout alone. Run this block from the kit root in a POSIX shell.

~~~sh
kit="$PWD"
out=$(mktemp -d)
mkdir "$out/before" "$out/samples" "$out/after"
node --input-type=module - "$out/samples" <<'JS'
import {cpSync} from 'node:fs';
import {withTree} from './selection/plan.mjs';
withTree(0,dir=>cpSync(dir,process.argv[2],{recursive:true}));
JS
(cd "$out/before" && node "$kit/selection/check.mjs" --check "$out/samples")
~~~

The first check should exit 1 with eight missed errors. Those are four applications with two failure modes. Use the exported patch on the disposable tree.

~~~sh
git -C "$out/samples" init -q
git -C "$out/samples" apply --check "$kit/change.patch"
git -C "$out/samples" apply "$kit/change.patch"
(cd "$out/after" && node "$kit/selection/check.mjs" --check "$out/samples")
~~~

Expect exit 0. Open the two reports in sequence. Only your four programs are required to pass. Switch to **All 7** while the second report is loaded. The other three callers still drop the error. A green test has meaning only for the scope you chose.

Keep the patch with its input revision, target, selection and report. Use a fresh output directory in CI. Exit 1 indicates missed failures or broken controls. Exit 2 means the runner could not complete the check. A different source digest requires fresh target evidence. See the [native run instructions](../twins/bench/i2c/selection/selection.md) and [pulse trace](../trace/README.md) for the next experiment.
