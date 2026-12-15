# Catch a device service failure in a QNX display program

**About 8 minutes · Beginner · QNX OS 8.0.0 · Developer tools**

You maintain a factory display. Its device service stops. A test can read from the replacement service, so the team is ready to ship. The display program still exits successfully when it fails to close its old connection. **Can you fix the exit without breaking a normal shutdown?**

By the end you’ll have a repair kit that another developer can open, check and accept. You’ll also know when a new source file needs its own QNX run.

## 1. Find the project

Download the [source ZIP](https://github.com/alejandro-publius/qnx-physical-ai/archive/refs/heads/main.zip), extract it and open **QNX-Hub-Guided-Tour.html** in a recent browser. Choose **Exit tour** and click the **QNX Hub** logo to return home. The exercise runs offline. You need no account, board or SDK. The links to GitHub and QNX documentation are optional.

1. Choose **Industrial automation**. Follow **related reports**.
2. Open **A failed close looks successful**. The report points to a proposed change in QNX’s Raspberry Pi samples. Follow **Raspberry Pi hardware samples** under **Check the recorded result**.
3. Check the source revision `4d3db29` and the target. You’re looking at tests recorded in a QNX 8 x86-64 virtual machine with a simulated I²C bus. The board name tells you where the source came from.

If you lose your place, choose the **QNX Hub** logo, then **Try a repair**. Select **Both library fixes** and **LCD display**.

## 2. Predict what the supervisor sees

On QNX a [resource manager](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.resmgr/topic/about.html) can expose a device as a file. The [test service](../twins/bench/i2c/selection/bus.c#L26-L65) handles device requests. Stopping it leaves the program holding an old handle.

Select **Normal close**. The library returns 0. The program exits 0. Now read [the last two lines](../twins/bench/i2c/sources/program2.c#L66-L67) before switching to **Service stopped**.

~~~c
smbus_cleanup(BUS);
return 0;
~~~

What will the supervisor see if `smbus_cleanup` returns an error?

![QNX reports EBADF. The library returns −4. The caller ignores it and exits 0.](service-restart.png)

**Check your prediction.** The program always returns 0. QNX reports `EBADF`, meaning the old handle is no longer valid. The library turns that into −4. The caller discards it.

Expand **Inspect LCD 1602 evidence**. In [the two saved rows](../twins/bench/i2c/recovery/apps.txt#L471-L472), the last number is the exit code. Both rows end in 0. The test harness reads 73 from the replacement service after the caller returns. That byte tells you a later request worked. It can’t tell you what the caller reported.

## 3. Fix one line, then look for a regression

Choose **Fix the display program**. Compare the source with the original.

~~~diff
-    smbus_cleanup(BUS);
+    if (smbus_cleanup(BUS)) return 1;
     return 0;
~~~

Switch between both conditions. [The new rows](../twins/bench/i2c/recovery/apps.txt#L499-L500) end in 0 for normal shutdown and 1 for service loss. The harness can still read 73. Return to **Service stopped**.

Choose **Compare two partial fixes**, then **Compare the other six passes**. Before accepting the second change, identify the program that lost its previous pass.

| Saved results | Display reports the failure | Light sensor reports the failure | Programs passing both tests |
|---|---|---|---|
| [First partial fix](../twins/bench/i2c/recovery/apps.txt#L835-L838) | Yes | No | 6 of 7 |
| [Second partial fix](../twins/bench/i2c/recovery/apps.txt#L863-L866) | No | Yes | 6 of 7 |
| [Both repairs kept](../twins/bench/i2c/recovery/apps.txt#L891-L894) | Yes | Yes | 7 of 7 |

Choose **Keep both repairs**. All seven programs now pass both conditions. Choose **Download repair kit**. Save `QNX-Repair-v1.zip` and keep the first page open.

## 4. Change roles

Open a fresh copy of **QNX-Hub-Guided-Tour.html** in another window. Exit the tour and click the **QNX Hub** logo. Choose **Try a repair** → **Open repair kit**. Select the ZIP you just downloaded.

Hub reconstructs the two supported example kits from this copy’s own data. It compares the bytes without extracting or executing the incoming ZIP. Inspect **Read the complete patch**. Choose **Keep v1 in this tab**. Try opening the same kit again. The second acceptance is blocked because the version has already changed.

For a lasting local history, run `node hub.mjs serve` in the extracted repository using Node.js 22.14+ on macOS or Linux. Open the printed address and repeat the import. **Accept as local v1** adds `sample-releases/raspberry-pi-0001.json`. The original sample stays intact. No change is sent to GitHub.

## 5. Decide whether the next edit can inherit the result

In the window that accepted v1, choose **Try the next sensor edit**. One temperature program now checks its input and limits consecutive failures. Six builds still match the archive. The seventh has different source.

1. Choose **Compare the host result**. All seven pass on the Mac. Would you approve this revision for QNX?
2. Choose **Check the QNX rerun**. A separate [QNX recording](combined-evidence.md) matches the edited files. It contains 14 application observations and four controls. Now a second kit is available.
3. Choose **Review locally** and accept v2. Open v1 and then v2. Each has its own source and patch. A new recipient needs v1 before v2. In the offline version, download both before reloading.

**What you learned.** A successful read and a successful shutdown are different observations. Test both, compare the same program across revisions, and ask for a fresh run when a build’s inputs change.

## Reproduce it from a terminal

These commands are optional. Run them at the repository root with Node.js 22.14+ and Git on macOS or Linux. The first creates temporary copies and changes no local releases. The second checks the saved QNX comparison.

~~~sh
node scripts/repair-roundtrip.mjs
node scripts/review-patch.mjs climate/all-seven.patch --result climate/verified/seven-qnx.json --strict --brief
~~~

Replace `seven-qnx.json` with `seven-host.json`. The same command should now exit **1**. The host run leaves the seventh QNX result unresolved. Exit **2** means the inputs could not be verified.

For an independent offline recheck, extract a kit you trust into an empty directory. In the folder containing `handoff.json` run `node scripts/review-patch.mjs --recheck`. Expect **PASS**. Always use a trusted verifier when reviewing someone else’s changes. Hashes alone cannot establish who ran a test.

## Where to go next

- **Try the edits in reverse.** In **Compare**, choose **Restore access · PR #3** and select **Try the LCD fix first**. The source changed. Why is the exit still 0? Look at the library’s answer, then choose **Add the library error return**. The display now reports the failed close. [Compare the four recordings](impact-trial.md#why-keep-a-fix-that-changes-nothing).
- [Compile the before and after trees](../twins/bench/i2c/checkout/README.md#try-a-review-in-two-directories) with a C11 compiler and POSIX threads. Expect 3 of 7 before, 7 of 7 afterward, four fixes and no regressions.
- [Make a fresh guest recording](../twins/bench/i2c/checkout/README.md#run-a-new-qnx-comparison) with QNX SDP 8.0, `qcc -Vgcc_ntox86_64`, GCC 12.2.0 and two virtual CPUs. Physical bus behavior requires a separate test.
- [Review your own patch](patch-ci.md), [return a change](../CONTRIBUTING.md) or [explore another industry](industries.md).

[Sample authors and proposed library changes](../twins/bench/i2c/checkout/NOTICE.md) · [Sensor change and attribution](../climate/NOTICE.md) · [Back to QNX Hub](../README.md)
