# Reproduce a device failure

Open [Simulate → Hardware lab](http://127.0.0.1:4173/#studio) in a running Hub. For a standalone copy, run `node scripts/demo.mjs --studio --out hardware.html` from the Hub root and open the file in a browser. It contains the recordings, interactive models, proposed changes and a four-case pack.

## A one-minute experiment

1. In **Climate sensor**, read the reported temperature of 30.469 °C. A single flipped bit changed the first word of a six-byte frame. The example still returned a reading.
2. Select **Clean frame** to recover 25.000 °C. Select **Reset fault** to return to the damaged frame. The guard in the experiment checks the frame at the virtual bus boundary.
3. Choose **Inspect patch** to see a separate C implementation that checks both words inside the sample. **Download patch ZIP** includes the diff, source hashes, test results and notices. The numbers cover the entire recorded experiment and stay fixed while you change inputs.
4. Use **Save case** and **Load case** to return to a specific input. To exchange several inputs, choose **Add to pack** or open [When a device reports success](../packs/virtual-hardware.json) in [Exchange](exchange.md). Cases contain settings only.

## What each result establishes

The baseline is a [pinned public sample checkout](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). The [source manifest](../web/studio-sources.mjs) lists the four paths and SHA-256 values. Each original C file runs against a [virtual interface](../lab/studio). The proposed [source changes](../lab/changes) run against the same inputs in temporary copies. These are independent experiments. No upstream approval is implied.

| Experiment | Recorded change | What remains open |
| --- | --- | --- |
| [Climate sensor](studio-climate.md) | The patch rejects all 48 single-bit changes accepted by the original. | A wrong value with a matching checksum can pass. |
| [LED matrix](studio-matrix.md) | All 16 failed chase writes now cause a failed exit. The full run also exercises setup. | A failed turn-off can still leave eight simulated LEDs lit. |
| [Keypad](studio-keypad.md) | One retry reduces duplicate keys from 8 of 16 to zero under the recorded press schedule. | A second error can drop the entry. A stuck key can still block. |
| [Light meter](studio-light.md) | The patch cleans up five post-open failure paths. | Swapped bytes still affect 65,280 of 65,536 words. The threshold decision is modeled. |

The browser replays host observations and updates model predictions. Virtual clocks and selected failures make it possible to repeat the same input. These trials cannot estimate field failure rates, device timing or electrical behavior. The paired test checks 182 controls across the four experiments.

## Rebuild on a host

Use Git, Node.js 22.14 or newer and a C11 compiler named `cc` on macOS or Linux. From the Hub root, put the samples in a separate temporary directory. The commands below require network access only for the Git fetch.

```sh
samples=$(mktemp -d)
git -C "$samples" init -q
git -C "$samples" fetch --depth=1 https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples.git 4d3db29046f3a732508f976bcb94970326838aba
git -C "$samples" checkout --detach FETCH_HEAD
node scripts/studio.mjs check "$samples"
node scripts/studio-changes.mjs "$samples"
node scripts/run-pack.mjs packs/virtual-hardware.json
```

The first Node command recompiles the originals and checks the recordings. The second recompiles both versions and compares patch behavior and controls with the published results. The last evaluates four cases using saved data and models. Keep the samples path for further builds.

## Repeat on another machine

- [Build the four original programs](studio-runner.md) for a host or prepare a disconnected QNX OS 8 run. Keep the expected build and results digests separately.
- [Compare a verified run](studio-compare.md) using **Compare runs → Choose run** or the CLI. A match means the same behavior was observed, including any faults. **Try a synthetic change** demonstrates the first difference.
- [Test a pair of builds](studio-pairs.md) on the same system to check the four proposed changes. Use the pair verifier for the two result folders. The browser comparison accepts the single-run JSON.

Native QNX execution requires an appropriate SDK and guest or board. The host results establish behavior with virtual I/O only.
