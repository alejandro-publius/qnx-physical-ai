# MotorKit sources and changes

QNX Hub uses ten files from the [QNX Raspberry Pi hardware component samples](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) at commit `4d3db29046f3a732508f976bcb94970326838aba`. The upstream files are unmodified. [source.mjs](source.mjs) maps each repository path to its local file, Git blob ID and SHA-256 digest. Run `node source.mjs` in this directory to check the bytes offline.

## Follow the cleanup result

- [DC client, lines 79–80](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/adafruit-dc-stepper-hat/c/motor/adafruit-dc-hat.c#L79-L80) and [stepper client, lines 100–101](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/adafruit-dc-stepper-hat/c/stepper/adafruit-stepper-hat.c#L100-L101) both call the MotorKit destructor and then return success.
- [MotorKit, lines 116–122](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/adafruit-dc-stepper-hat/c/lib/motor_kit.c#L116-L122) uses the original void PCA9685 destructor.
- [PCA9685, lines 110–120](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/pca9685-servo-controller/c/lib/pca9685.c#L110-L120) calls the [I²C library](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/rpi_i2c.c#L281-L292). These four library and header files are shared with the seven-client test suite in `../i2c/sources`.

The two MotorKit programs extend the set of consumers inspected on the host. The archived QNX service-restart observations cover the earlier seven clients only. The host checks use simulated I/O.

## Attribution

- Copyright (c) 2024, 2026, BlackBerry Limited. All rights reserved. The upstream samples and libraries carry [Apache License 2.0](../i2c/Apache-2.0.txt).
- [motor_kit.c](sources/lib/motor_kit.c) retains the MIT notice for code based on [Adafruit CircuitPython Motor](https://github.com/adafruit/Adafruit_CircuitPython_Motor). Copyright (c) 2017 Scott Shawcroft for Adafruit Industries LLC.
- [pca9685.c](../i2c/sources/pca9685.c) retains the permission notice for code based on [Adafruit CircuitPython PCA9685](https://github.com/adafruit/Adafruit_CircuitPython_PCA9685). Copyright (c) 2016 Adafruit Industries. Author Tony DiCola.

Keep the source headers and license text with redistributed copies. Local comparisons draw on [Mohit242-bit’s I²C recovery change in PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) and [alejandro-publius’s cleanup status proposal in PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13). Hub’s checked PCA9685 and MotorKit cleanup calls and caller changes are separate proposals. Applying those patches creates modified copies.
