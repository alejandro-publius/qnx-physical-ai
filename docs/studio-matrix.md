# One rejected SPI write can leave a row lit

Open [Hardware lab](http://127.0.0.1:4173/#studio) and select **LED matrix**. The healthy display and the selected run show the same position in the command sequence. The result on the right describes the entire run.

1. Start at **22 · Row 4 off**. The display receives register `0x04` and value `0x00` in the healthy run. The virtual bus refuses that write in the other run.
2. Select **Next write**. Row 5 lights at the same virtual time, 400 ms. The failed run now has two rows lit.
3. Choose **End**. Eight LEDs still glow on row 4. The sample logged one diagnostic, called SPI cleanup and returned 0.
4. Choose **Turn on** for row 4. Its flash disappears. Choose **Clear** for the same row and the program stops at write 10, before any flash. **Healthy run** restores the control.

Use the slider or arrow buttons to inspect individual writes. Playback starts on request and spaces out the writes for inspection. The clock shows the accumulated delays requested by the C sample. Several writes can share a timestamp.

## What the sweep measures

The [pinned sample](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/led-max7219-matrix-8x8/c/src/led-max7219-matrix-8x8.c#L88-L106) checks setup and clear failures. The row chase ignores the return values from the on and off calls. **16 of 30** single-write failures therefore return 0. The clean run and the SPI configuration failure are separate controls.

| Refused call | Runs | Diagnostics per run | Exit | Cleanup | Display outcome |
| --- | ---: | ---: | ---: | --- | --- |
| None | 1 | 0 | 0 | Called | Eight flashes, then dark |
| SPI configuration | 1 | 1 | 1 | Skipped | No writes |
| Setup writes 1–6 | 6 | 2 | 1 | Skipped | Chase never starts |
| Clear writes 7–14 | 8 | 2 | 1 | Skipped | Chase never starts |
| Odd writes 15–29 | 8 | 1 | 0 | Called | One missed flash |
| Even writes 16–30 | 8 | 1 | 0 | Called | Eight LEDs left on |

The [host recorder](../lab/studio/matrix/record.c) starts each run with a zeroed register map. An accepted two-byte write updates one register. A rejected write leaves it unchanged. Cleanup releases the simulated connection and leaves the registers alone. Each row is either fully on or fully off in this sample. Bit 0 of `rows` represents row 1. The [independent check](../web/studio-matrix.mjs) predicts each pulse and any missed turn-off from the write number, then verifies all 615 recorded writes and every exit path.

These observations cover host C and virtual SPI. They establish neither physical LED persistence nor timing, electrical behavior or execution on a QNX target.

## Reproduce the original

With the official samples checked out at `4d3db29046f3a732508f976bcb94970326838aba` in `sample-source`, run these commands from the Hub root.

```sh
node scripts/studio.mjs record sample-source matrix > matrix-recording.json
node --test tests/studio-matrix.test.mjs
node scripts/studio.mjs check sample-source
```

The first command builds only the pinned matrix sample and local test double. The test checks the saved recording, including malformed examples. The final command rebuilds all four devices and compares them with their saved recordings.

## Report an interrupted row chase

The [candidate patch](../lab/changes/matrix.patch) checks both row updates. At the first rejected write it stops the loop, runs SPI cleanup once and returns 1. In a second host sweep, all 16 chase failures reached the caller. The [comparison](../lib/change-matrix.mjs) checks the entire sequence through the refused write, the elapsed virtual time, the exit code and cleanup. It also requires all 16 other runs to match the original.

For write 22 the patched program stops at 400 ms with row 4 still lit. A caller can now detect the error. Restoring the display would require a separate recovery strategy.

Run `node scripts/studio-changes.mjs sample-source` to apply the candidate patches to temporary copies and compare the host runs. The samples checkout stays untouched.
