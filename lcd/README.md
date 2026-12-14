# What happened after write 44?

A QNX sample can report failure to its caller and still send another 7,750 writes. This codelab lets you reproduce that difference, test a change and take just the evidence back to a reviewer.

## 1. Predict the failure

Open QNX-Hub-Review.html and choose the LCD write replay on the Samples page. Choose First letter and Write fails. The first six commands use 36 writes. A cursor command uses six more. The first character is H. Its high nibble uses writes 43, 44 and 45. The middle write sets the enable bit.

At position 44 the virtual service rejects byte 0x4D at I²C address 0x27. Which program would pass an exit-code-only check? Both versions that report an error return 1. Only the version that propagates failure through each LCD helper stops there. It calls cleanup once. The display is an instruction preview, not a claim about a physical LCD.

Move to Last write. No later writes remain, so the two reporting versions look the same. Choose Both fail at 44. All three report failure, even though two keep sending. Switch to Clean control and check all three return 0.

## 2. Reproduce a selected case on your host

Use Download patch + test. Extract to a fresh directory. From there run the commands below with Node.js 22.14+, Git and a C11 compiler named cc on macOS or Linux. No package installation or QNX SDK is needed for the host test. Only compile trusted C files. This is a local build and execution, with no sandbox provided by the kit.

~~~sh
node run.mjs
node run.mjs --review return.json
~~~

The downloaded case supplies request.json and change.patch. The runner compares the patch with the expected change, applies the same bytes to pinned source files in a temporary folder, checks fixed.c and compiles the selected client. Each of the four checks runs in a fresh process. A successful run returns 0, a behavior mismatch returns 1 and invalid input or compilation failure returns 2. Output files are created exclusively. Choose a new --out filename for each additional run.

Choose Open result in the page. Select return.json. The reviewer recomputes the four outcomes instead of trusting a pass flag. It also accepts a failed run. It checks the case identifier if this tab issued the request. In a fresh tab it treats imported results as saved evidence. These checks do not establish the identity of the author.

## 3. Catch the false fix

~~~sh
node run.mjs --client deferred.c --out late.json
~~~

At write 44 the deferred control should fail. The process reports an error, but 7,794 total attempts exceeds the expected 44. Inspect late.json on the same page. For a sensitivity check, select 7,794 and export a fresh kit. Both reporting implementations can pass the last-write case. This is why the default is 44.

Use your own trusted sample with the same main(void), LCD_BACKLIGHT, command sequence, messages and driver API. The fixture tests this application contract. A different message or peripheral requires a new reference.

~~~sh
node run.mjs --client /path/to/lcd-1602.c --out mine.json
node run.mjs --sweep
node evidence.mjs
~~~

The sweep uses a fast application-level C double for the three included variants. It resets the sample state for each single-error position plus clean, cleanup-only and two dual-failure controls. It checks the intended bytes using an independent LCD model and an FNV-1a checksum of the attempted bytes. The host call boundary returns −3 for a rejected operation and −4 for failed cleanup. The included QNX x86_64 application sweep uses the same double. Those byte-identical logs are separate from the service runs.

## 4. Return a new guest result for your write

The downloaded request can run a smaller native comparison. Pick a position outside the reference service set, for example 194 on the exclamation point. The initial display labels this as an application-level test. Download its kit. With the configured environment described below, run from the extracted folder.

~~~sh
node guest.mjs stage run 2 --case
bash mac-guest.sh run
node verify.mjs --guest run native.json
~~~

This chooses a new schedule from the request. One normal run, one rejected transfer, one service exit before cleanup and one combined fault run for each of three implementations give 12 rows. The Mac helper needs MAC_QNX set to its installation directory. The standalone Linux route uses bash linux-guest.sh run in the middle.

Open native.json with **Open result** in the issuing tab. The viewer checks the request, compiler, kernel, CPU count, ordered outcomes, executable hashes and the observer that scheduled the test. A duplicate return cannot consume the same active request twice. Choose **Save this replay** while viewing that write. A second browser can rerun the comparison without an SDK. A previously saved return is labeled as a replay. Host and guest JSON files contain no source code.

At write 194, the service rejects byte 0x2D. The cleanup-only control reports success. The deferred control reports an error. Both issue 7,600 further writes. The stopping version attempts 194 writes in total, reports the error and attempts cleanup exactly once.

The supplied evidence checks for accidental drift. It cannot authenticate a runner or prove a separate person ran anything. A new guest case exercises the three pinned clients. The trusted custom C path described above is a host test.

## 5. Apply the fix to a clean checkout

The combined patch starts at QNX revision 4d3db29046f3a732508f976bcb94970326838aba. From the extracted kit the following commands modify only the new sample clone. The original repository is public. Use an existing clean clone if offline.

~~~sh
git clone https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples.git samples
git -C samples checkout --detach 4d3db29046f3a732508f976bcb94970326838aba
git -C samples apply --check ../change.patch
git -C samples apply ../change.patch
node run.mjs --client samples/lcd-1602/c/src/lcd-1602.c --out checkout.json
~~~

The new program stops issuing writes at the first library error. It always attempts cleanup, even if rendering failed. The return combines both statuses. It cannot undo earlier writes or guarantee the final state of a physical peripheral.

## 6. Inspect or repeat the native run

The service path uses the real sample library and QNX devctl calls to a QNX resource manager on /dev/hub-lcd-case. It rejects one transfer with EIO, compares the client’s attempted byte checksum to its own, counts accepted transfers and sends a final receipt. A separate thread checks mutex availability after cleanup. The earlier service exit study supplies the library edits. Here the primary fault is a write error. The service is still available for normal cleanup unless the scenario requests both failures. Delays are suppressed.

The two-vCPU run covers 20 single-failure positions and four controls for each of three implementations. The four-vCPU run reverses the order and adds eight positions per implementation. All 72 shared rows agree. The service records cover 28 unique write failures in total. Only the app-level double covers all 7,794 positions.

Use your own QNX SDP 8 installation with QNX OS 8.0.0 x86_64, kernel 2026/10/30-09:10:05EDT, GCC 12.2.0 and qcc -Vgcc_ntox86_64. Staging files and QEMU images must stay local. In this directory, choose a fresh output name. To repeat with the alternate order replace 2 with 4.

~~~sh
node guest.mjs stage run 2
bash mac-guest.sh run
node verify.mjs --guest run
~~~

The recorded runs used the preconfigured private Mac-QNX Linux SDK volume and QEMU runner. Set MAC_QNX to that installation’s absolute directory. The Mac helper verifies its version before launching. It has no setup or login path. For a separate disposable x86_64 Linux machine, use bash linux-guest.sh run for the middle command with an empty writable /vm directory, the SDK in $HOME/qnx800, mkqnximage with its QEMU packages, Python 3, file, sha256sum and qemu-system-x86_64. The standalone Linux launcher was syntax-checked only. Both use the same image builder and prohibit guest networking.

To repeat the full application-level double on QNX, run node bulk.mjs stage app, then bash mac-guest.sh app and node bulk.mjs check app. This recipe also cross-compiles the three test programs with qcc -Vgcc_ntoaarch64le. ARM64 execution is untested. The binary hashes in evidence/arm.sha256 document builds only.

## Scope and credits

The complete distribution contains the original notices and Apache-2.0 text for the QNX sample sources. Hub’s additions use the MIT license. The library combines the I²C portion of [PR #3 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) and [PR #13 by alejandro-publius](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13). Hub adds the LCD changes, controls, service, checks and reviewer. The control called Report at end is deliberately incomplete. A passing case is evidence about these inputs, with no claim of general hardware reliability or real-time latency.
