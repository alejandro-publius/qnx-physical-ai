# When the service disappears

A cleanup error and an unusable library are different problems. In this experiment, the QNX resource manager exits before the real close. The client observes EBADF. A second thread tries to acquire the library mutex without waiting. The test only attempts a fresh read if that succeeds and the obsolete descriptor has been discarded.

| Pinned library | Cleanup after the service exits | Second thread | Test read in the same process |
| --- | --- | --- | --- |
| [Original](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) | 0 | Busy | Skipped |
| [PR #3 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) | 0 | Free | 73 |
| [PR #13 by alejandro-publius](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) | −4 | Busy | Skipped |
| Both applied locally | −4 | Free | 73 |

No automatic retry was added to a sample. The test calls the original main function and keeps its return as the process exit, then makes a read before the process ends. The service answers with 42 in its first generation and 73 in its second. Each service reports its own received request count before exiting. A read marked skipped is an observation of a busy lock or retained handle. It is not a measured timeout.

## Compare two changes case by case

Run from the **root of the seven-sample kit** with Node 22.14+ and Git. Within the full Hub source, first change directory to twins/bench/i2c.

~~~sh
node recovery/pairs.mjs --audit pairs.csv
node recovery/pairs.mjs 35 37 comparison
node recovery/pairs.mjs 37 39
~~~

The audit checks the recorded inputs, builds and guest observations before enumerating the 120 distinct unordered pairs with both library changes present. There are 27 equal totals, all with different passing samples. These are combinations of controlled edits in one experiment.

The second command **exits 1 by design**. Its two inputs each pass 4/7. One caller starts reporting the failure and another stops reporting it. The new folder contains a review and preserve.patch for the original pinned source. The third command checks the proposed set, which passes 5/7 with no losses. Use new output paths. Exit 0 means no previously working checks were lost. Exit 2 indicates an invalid request or evidence problem.

Add the numbers of the desired edit groups to obtain the set number. Group 1 reports library cleanup failure, 2 repairs the LCD caller, 4 repairs BH1750, 8 repairs SHT3x, 16 repairs the PCA9685 wrapper and 32 releases the lock and clears the handle. Set 33 combines both library proposals. Set 63 includes all caller changes.

The search keeps the candidate's groups and preserves each individually working reporting and recovery check from either side. It adds the fewest groups needed among the recorded sets. Ties go to the lower set number. The review identifies a sample that loses a required check if each added group is removed. Inspect the complete diff before using it on the original checkout. The method addresses these six groups, seven samples, one guest configuration and these service conditions.

## Verify without an SDK

Run the commands below in the directory containing this guide using Node 22.14+ and Git. The verifier reconstructs each revision from the pinned public sources and checks the inputs, boot markers, build lists, transcript order, statuses, cross-thread lock check, follow-up values, final cleanup and actual exits. It compares the reduced run with every result of the full sweep. A digest supports consistency checks. It does not prove who ran a test.

~~~sh
node verify.mjs
~~~

- **48 library cases.** Four revisions, four scenarios and three repeats in rotating order. In addition to a service exit, the tests cover an initially absent service, a preclosed handle and a clean control. See [probe.c](probe.c), [stage.mjs](stage.mjs) and [guest.txt](guest.txt).
- **896 app runs.** Six candidate edits × all subsets give 64 source combinations. Each of seven samples runs with a clean close and a service exit. The service is still active during the clean close. The client uses the complete library, observes a real devctl round trip and waits for the first resource manager process to exit before starting the next. The original seven sample workloads issued 1,001,088 requests. The LCD loop accounts for 997,632. Follow-up reads add 672 requests. See [application.c](application.c), [apps.mjs](apps.mjs) and [apps.txt](apps.txt).
- **88 reruns on another boot.** For this fixed target, harness, service and toolchain, a build key includes client ID, the compiler options and every variable source input. There are 44 distinct clients. [focused.mjs](focused.mjs) schedules each twice without reading the recorded results. The new build matched all 45 executable hashes including the service. [The smaller run](focused.txt) reproduces every field for all 896 cases when grouped by binary and scenario. This eliminates 808 repeated executions in this matrix. The comparison does not establish a wall-clock speedup or a safe reduction for timing-sensitive or nondeterministic workloads.

All three recordings came from QNX OS 8.0.0 x86_64 in QEMU. The library and full runs used two virtual CPUs. The smaller run used one. These are separate from the earlier preclosed-handle sweep. The guest had no physical controller. The controller responses are fixture data. Sample delays were shortened. The app test includes the library in the test translation unit to inspect the file descriptor and mutex. It redirects the device path to /dev/hub-i2c-test. The app never opens a physical bus.

## Rebuild on a QNX SDP 8 host

From this directory, stage new inputs into fresh folders.

~~~sh
node stage.mjs /tmp/hub-probe
node apps.mjs /tmp/hub-apps
node focused.mjs /tmp/hub-focused
~~~

Each folder contains a unique boot ID, inputs.sha256 and src. Use one isolated QNX 8 x86_64 guest per folder. After sourcing qnxsdp-env.sh, run sh build.sh from the corresponding src. Install the resulting bin/hub-case* programs in /system/bin in a disposable guest. Run sh observe.sh there with no other test service active. The observer and its service use the same private pathname across tests. The resource manager returns its last receipt and exits voluntarily. The observer waits for the child, then waits for the pathname to resolve to ENOENT. A transient ESRCH during that transition is retried. A build without the expected QNX startup layout should use the manual guest method.

Alternatively, copy only one staged src at a time to an empty /vm in the Linux SDK environment and use bash src/image.sh as in the [native QEMU guide](../README.md). It expects $HOME/qnx800. Use the serial-only guest configuration with no network interface. Save its console log privately. Never distribute the SDK, image, activation data or original unfiltered console log.

~~~sh
node verify.mjs --probe /path/to/probe.log
node verify.mjs --apps /path/to/apps.log
node verify.mjs --focused /path/to/focused.log
~~~

These commands compare the supplied boot's serial observations against the pinned experiment. For an independent rebuild also examine the generated input manifest and compiler output. The build files in this folder describe the included recordings only. When inputs, flags, fixtures or the operating system change, repeat the full comparison before relying on the shorter schedule.

## How to interpret the records

In guest.txt the first three columns are repeat, revision and scenario. Revisions 0 through 3 follow the table above. Cases are clean, initially absent, preclosed and exited service in that order. After READ come first status, first byte, open and close error, cleanup, cached flag, lock result, retry return, new byte, final cleanup, library opens and process exit.

In apps.txt and focused.txt the first three numbers are the edit mask, compiled client index and fault flag. After APP come sample ID, request count, close error, cleanup return, sample return, cached flag, worker mutex result, new byte, retry return, last cleanup and actual exit. Status 99 is skipped. An unmeasured byte field is zero. A busy mutex returns 16 and a failed close returns error 9 on this target.

Edit bits 1, 2, 4, 8 and 16 are the library return, LCD, light sensor, temperature sensor and PWM wrapper. Bit 32 adds the lock and descriptor corrections from Mohit242-bit's [revision da92b86](https://github.com/Mohit242-bit/Raspberry-Pi-Hardware-Component-Samples/tree/da92b8628e80d15c1716afc2cf945e75d8936316). [retry.patch](retry.patch) records that diff alone. [pair.patch](pair.patch) combines it locally with [8461cdf](https://github.com/alejandro-publius/Raspberry-Pi-Hardware-Component-Samples/commit/8461cdf036aaba8b6d9c20709539ba4af7542e61). Both apply against the original pinned sample source. Preserve the Apache 2.0 notices. No upstream acceptance or outside endorsement is assumed.
