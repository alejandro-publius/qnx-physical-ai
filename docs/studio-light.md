# When 213 lux becomes zero

Open **Light meter** in the [Hardware lab](http://127.0.0.1:4173/#studio) and choose **False zero**. The source sends `01 00` in hexadecimal, or 256 counts. The virtual bus reverses the bytes. The BH1750 example accepts `00 01`, divides one count by 1.2 and prints `lux: 0`. The bus reports success.

Select **Clean control** to restore the byte order. The sample now prints 213 lx. In both cases, the nominal input is 213⅓ lx. The white tick on each bar marks the same threshold. The browser classifies values at or above it as bright. The sample itself only prints whole lux.

## Try the controls

| Experiment | Action | What to check |
| --- | --- | --- |
| Swapping equal bytes | Choose **Equal bytes** | Both bytes are `01`. The sample still prints 214 lx. |
| Loss of precision | Choose **Lost fraction** | A clean count of 1 represents ⅚ lx. At a 0.5 lx threshold the sample’s zero gives a false dark result. Raise the threshold to 0.9 lx and both values classify as dark. |
| Stale data | Choose **Clean control**, then **Repeat previous read** | A previous count of zero hides the new 256. Set the previous count to 256 and the error becomes invisible. |
| Refused transfer | Choose **Refuse read** or **Refuse mode write** | The program returns −1 and skips its cleanup call. There is no measurement to classify as dark. |

Use the high and low byte sliders to change either byte independently. The raw count is 256 times the high byte plus the low byte. The input spans 0 through 65,535 counts. The threshold spans 0.1 through 54,613 lx in tenths. The bars share a scale that adjusts to the current pair and threshold. Decisions compare exact fractions before display formatting.

The model also repeats the selected transfer across every 16-bit input while holding the threshold and previous count fixed. At 100 lx, a swap gives **119 false dark and 119 false bright** decisions. Many other swaps change the printed number while leaving it on the same side of the threshold. Refused transfers produce no decisions.

## What the host run checks

The [recorder](../lab/studio/light/record.c) calls the unchanged [sample’s conversion function](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/light-sensor-bh-1750/c/src/light-sensor-bh-1750.c) twice for each 16-bit word, once in each byte order. It checks each integer result against the quotient of five times the delivered count divided by six. The [saved recording](../web/studio-light.json) summarizes all 131,072 conversions.

- Swapping changes the reported value for **65,280 of 65,536** inputs. The remaining 256 have identical bytes.
- Exactly one swap changes a positive reading to zero, at count 256.
- With normal byte order, 10,923 conversions are exact and 54,613 discard a fraction. Counts 0 and 1 both print zero.

Eleven separate runs exercise the program entry point. The virtual bus checks bus 1, address `0x23`, the mode command `0x10` and two-byte reads. A virtual wait checks each 200,000 µs sleep request and stops successful runs after one or two cycles. Failed writes skip the read. A failed read prints both error messages, even after a previous successful cycle. The recorder counts explicit cleanup calls. It does not measure operating system resource lifetime.

## Review the proposed cleanup change

The [patch](../lab/changes/light.patch) adds one explicit cleanup call when allocation or a transfer fails after opening the bus. It assumes the standalone sample owns bus 1. The [pinned I²C library](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/rpi_i2c.c#L341-L430) opens or reuses a descriptor before allocating the message or submitting the transfer. These two errors leave the descriptor in its cache.

An open failure is different. The [open helper](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/rpi_i2c.c#L40-L82) returns before unlocking the mutex on that path. Cleanup would try to lock the same mutex. The patch skips cleanup for that error, and the recorder rejects any such call.

The [comparison](../lib/change-light.mjs) checks five post-open failures. These cover allocation and operation errors on reads and writes, plus a read error after a successful cycle. Five successful runs and the failed open are unchanged controls. All outputs, return values, transfer counts, wait counts and sweep totals must match.

The library’s [cleanup routine](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/rpi_i2c.c#L280-L292) returns success even if closing fails. These tests establish only that cleanup was requested. The proposed change leaves the library, byte order and conversion logic untouched.

## Reproduce the result

Set `samples` to the pinned checkout in the [Hardware lab guide](studio.md), then run these commands in the Hub directory.

```sh
node scripts/studio.mjs record "$samples" light
node --test tests/studio-light.test.mjs tests/change-light.test.mjs
```

The browser models edited inputs from the sample arithmetic. The host run uses virtual I²C and replaces delays and signal registration. It cannot establish actual illumination, sensor calibration, bus reliability or QNX timing. The counts describe an exhaustive set of inputs. They cannot predict field error rates.
