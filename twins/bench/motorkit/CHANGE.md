# When cleanup fails two wrappers below the caller

The DC and stepper examples both finish by calling `motor_kit_destroy` and returning zero. A supervisor can therefore see success even when closing the bus failed. [Follow the original calls](NOTICE.md#follow-the-cleanup-result) from each program to the shared I²C library.

## Reproduce the failure offline

In this directory, use Node.js 22.14 or newer, Git and a C11 compiler named `cc` on macOS or Linux.

~~~sh
node source.mjs
node check.mjs
node check.mjs --verify host.json
~~~

The [host harness](host.c) substitutes an in-memory register bank for the I²C device and skips delays. It uses a private file descriptor for the close operation. Closing that descriptor immediately before the library attempts cleanup produces `EBADF`. The harness checks the library result, the program exit and whether a second thread can acquire the lock.

**Look for the first layer that discards a failure.** Once the common library propagates the error, a failed close returns `I2C_ERROR_CLEANING_UP` (−4). The unchanged MotorKit examples still exit 0. With [the caller patch](callers.patch), both should exit 1. A normal close should still exit 0.

## Review the edits in order

| Layer | Change | What the caller can observe |
| --- | --- | --- |
| Shared I²C library | [Combined library edits](../i2c/recovery/pair.patch) | The library reports a failed close, clears the handle and unlocks the mutex. |
| PCA9685 driver | [Checked destructor](../i2c/wrapper.patch) | `pwm_driver_pca9685_destroy_checked` returns the bus cleanup status. |
| MotorKit | [Checked destructor and two callers](callers.patch) | `motor_kit_destroy_checked` saves that status, clears the kit and returns it. Both programs map any nonzero status to exit 1. |

The MotorKit patch applies to the four matching paths in the [pinned sample tree](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). The checked PCA9685 declaration and implementation are required at build time. On a full checkout with the seven-client repair already applied, only `callers.patch` remains.

Existing callers can still use the original void destructor. It delegates to the checked function and discards its return value. Passing a null kit remains a no-op for that interface. The checked function reports `EINVAL` for null. Once a non-null kit is destroyed, callers must consider it invalid even when cleanup failed.

The experiment tests final bus cleanup on the host. Earlier device operations and reset errors are outside its scope. The two programs have no recorded QNX guest result here. The archived seven-program service-restart comparison is a separate experiment.
