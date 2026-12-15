# QNX Hub in action

QNX Hub shows which programs depend on the code you’re editing and helps another engineer check your fix. The map follows VS Code live. The QNX results replay recorded tests on QNX OS 8.0.0 in x86-64 QEMU. The display example uses a simulated I²C bus.

[Open the project](https://github.com/alejandro-publius/qnx-physical-ai/tree/bb7b0f45ef382e02adf9094fa5321a1256eac10b) · [Original screenshots](#original-screenshots)

### 1. Browse by industry

Start with eight industries. Choose Medical devices and open Phila’s simulated probe failure.

![The medical device directory opens a side-by-side alarm test](actions/01-industries.gif)

### 2. Follow an edit in VS Code

Switch from the display to the shared I²C library. Edit one return value and the floating map flags seven programs for retesting. Undo clears the warning.

![The live VS Code map flags seven programs after an edit and clears on Undo](actions/02-editor.gif)

### 3. Trace a dependency

Select the light sensor, follow it to the shared library, then open the LCD code from the list of seven programs.

![The map links the sensor and display to the same I²C library](actions/03-dependencies.gif)

### 4. Compare and revert a fix

Stop the service in the QNX replay. The display still reports success. Select After to see the error, then Revert to restore the original preview.

![The LCD reports a failed close after the fix](actions/04-before-after.gif)

### 5. Fix all seven programs

Only three programs report the failure after the library fix. Repair the LCD and the count rises to four. Fix the remaining callers and all seven report it.

![The number of programs reporting the failure rises from three to four to seven](actions/05-seven-programs.gif)

### 6. Inspect ROS 2 calls

Find shared memory and message calls in ros2graphd.cpp. Switch between Hub’s QNX probes to see how long those operations took in the test programs.

![A ROS 2 source file leads to Hub’s QNX message and shared memory probes](actions/06-ros2.gif)

### 7. Change a timing limit

Raise the limit from 192.435 to 192.436 µs. That extra nanosecond brings run four inside the limit. All five two-vCPU runs now qualify.

![The two-vCPU result changes from four of five to five of five](actions/07-timing.gif)

### 8. Catch a stale alert

Extend the QNX replay to request 1065. The nine-bit check accepts an old alert in all 200 trials. Reserved tickets reject it in all 200.

![Replaying a delayed pulse exposes the failure, then tests reserved tickets](actions/08-pulse.gif)

### 9. Export a tested repair

All seven programs pass on the host, but only six builds match the QNX records. Check the new sensor run and download the repair kit.

![The new QNX result restores the seventh match before export](actions/09-share.gif)

### 10. Unplug a simulated probe

Trigger an alarm in Phila and disconnect the simulated probe. The original code clears the alarm. Ebenworks Systems’ fix keeps it on. This host test uses synthetic readings.

![A simulated disconnect clears the alarm before the fix and holds it after](actions/10-phila.gif)

### 11. Look up a QNX package

Search 2,417 package names for libpng. Switch between Arm64 and x86-64 to compare the versions listed for each target.

![The package directory filters libpng listings by processor](actions/11-packages.gif)

### 12. Find the first counter error

In the Linux test, jump to the first stale dashboard alert the ten-bit counter accepts. Step back to request 2088, then forward to see it fail at 2089.

![The ten-bit check changes from correct to incorrect in one request](actions/12-counter.gif)

### 13. Review a teammate’s repair

Open the exported ZIP in a second copy of Hub. Check the result, accept version 1 and see it in the tab’s local history.

![A second tab verifies and accepts the repair kit locally](actions/13-handoff.gif)

[Download the source and offline demo](https://github.com/alejandro-publius/qnx-physical-ai/archive/bb7b0f45ef382e02adf9094fa5321a1256eac10b.zip) · [Try the display repair](https://github.com/alejandro-publius/qnx-physical-ai/blob/bb7b0f45ef382e02adf9094fa5321a1256eac10b/docs/repair-codelab.md)

## Original screenshots

### Browse all eight industries

![Browse all eight industries](https://raw.githubusercontent.com/alejandro-publius/qnx-physical-ai/bb7b0f45ef382e02adf9094fa5321a1256eac10b/docs/industry-directory.png)

### Inspect the display in VS Code

![Inspect the display in VS Code](https://raw.githubusercontent.com/alejandro-publius/qnx-physical-ai/bb7b0f45ef382e02adf9094fa5321a1256eac10b/docs/floating-map.png)

### Trace the error through the library and display

![Trace the error through the library and display](https://raw.githubusercontent.com/alejandro-publius/qnx-physical-ai/bb7b0f45ef382e02adf9094fa5321a1256eac10b/docs/service-restart.png)

### Match ROS 2 calls to QNX probes

![Match ROS 2 calls to QNX probes](https://raw.githubusercontent.com/alejandro-publius/qnx-physical-ai/bb7b0f45ef382e02adf9094fa5321a1256eac10b/docs/ros-probes.png)

### Compare recorded timing results

![Compare recorded timing results](https://raw.githubusercontent.com/alejandro-publius/qnx-physical-ai/bb7b0f45ef382e02adf9094fa5321a1256eac10b/docs/probe-timing.png)

### Find the stale alert at request 1065

![Find the stale alert at request 1065](https://raw.githubusercontent.com/alejandro-publius/qnx-physical-ai/bb7b0f45ef382e02adf9094fa5321a1256eac10b/docs/pulse-review.png)
