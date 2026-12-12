# When does one key press look like two?

Open **Keypad** in the [Hardware lab](studio.md) at `#studio`. Start with **Fail on release** and press **5**. The scanner returns **55** for a single 245 ms press. Choose **No fault** to see the clean result of **5**. Try **Fail on release** with **8** to see why row position matters.

## Read the two scans

The [sample](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/keypad-numeric/c/src/keypad-numeric.c) drives each row low, waits 10 ms and reads the columns. After finding a low input it polls the same column, sleeping 100 ms after each successful low poll. A failed poll ends this loop just like a high level. The function returns the character even when the contact is still closed.

Times in the panel are measured from the start of the trial in virtual milliseconds. The held bar ends at release. The two scan bars mark when the scanner is active. Each returned key appears beside its scan's end time.

| Input | First scan | Second scan | Output |
| --- | --- | --- | --- |
| 5, no fault | Waits until 320 ms | No contact | 5 |
| 5, fail on press | Skips the failed read | Reaches 5 at 260 ms, after release | None |
| 5, fail on release | Returns at 20 ms | Reaches 5 at 240 ms, returns at 340 ms | 55 |
| 8, fail on release | Returns at 30 ms | Reaches 8 at 260 ms, after release | 8 |

The two scans are separated by 200 ms, as in the sample's main loop. After a failed release read, the second scan reaches each row at 220, 240, 260 or 280 ms. A 245 ms hold puts the release between rows two and three. **8 of 16 keys repeat** under this specific timing. Changing the hold or the gap can change that count.

## Reproduce the recording

Set `samples` to a checkout of `qnx/Raspberry-Pi-Hardware-Component-Samples` at `4d3db29046f3a732508f976bcb94970326838aba`. Run these commands from the Hub root.

```sh
node scripts/studio.mjs record "$samples" keypad
node --test tests/studio-keypad.test.mjs
```

The [recorder](../lab/studio/keypad/record.c) calls the unchanged C functions `init_gpio` and `scan_keypad` with virtual GPIO and time. The [browser](../web/studio-keypad.mjs) selects among [169 recorded trials](../web/studio-keypad.json) and checks all their reads, return times and keys against independent predictions.

- **No key** checks that an idle matrix stays silent.
- **No fault** checks that all 16 single contacts return their own character once.
- **Fail on press** refuses the first read of a closed contact. All 16 presses are missed.
- **Fail on release** refuses the first release poll. All 16 return early and eight repeat.
- **Two keys** covers all 120 distinct pairs. Each returns the first key in row order, breaking ties by column.

In the recording, each trace pair consists of a hexadecimal cell index in row order followed by `H` for high, `L` for low or `E` for a refused GPIO read. The empty string is the scanner's zero return. The character `0` is a real key.

The model assumes isolated contacts and ideal logic levels. It omits electrical interactions between rows, switch bounce, driver latency and scheduling delays. These host recordings cannot establish error rates or timing on a physical keypad.

## Try a release retry

The [candidate patch](../lab/changes/keypad.patch) retries one failed release poll per press. For key **5**, the trace still contains the error at 20 ms. The retry immediately sees the contact low, and the scanner waits until 320 ms to return **5** once. The [comparison](../lib/change-keypad.mjs) checks for the error and retry, the same return times as a clean press on each key, and unchanged results in all 153 other trials.

This brings repeated keys from eight to zero in the 16 release-error trials. A second error during the release wait suppresses the entry. The change leaves failed initial reads and indefinite waits for physically stuck keys unresolved.
