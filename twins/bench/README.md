# Replaying public hardware recordings in QNX Hub

On December 12, 2026, Hub checked one recorded board run and seven logic analyzer
captures offline. The checks used data files only. We ran no third-party binaries
and made no connection to a board, instrument or medical device.

| Input | What we checked | Observed result |
| --- | --- | --- |
| [ShadowDeploy Pi 4B rollback](https://github.com/SungJaeYu/qnx-shadow-deploy/tree/4aa59639cccf7f4726029c069e544dd00c13f193/docs/evidence/pi4-rollback-demo) | Genome Lab checked source and sequence. The adapter matched the run, position and receipt deadline against the broker. | All 100 matched. The source switched to the candidate at 21 and back to baseline at 41. The longest recorded acquisition-to-receipt interval was 197,963 ns against 10 ms. |
| [SHT31](https://github.com/sigrokproject/sigrok-dumps/tree/0ad13477abc959d37fc9a5acbd23901c371c9c76/i2c/sensirion_sht3x) | Hub's climate checker recomputed two checksums for every complete six-byte reading. | All 24 checksums matched. The checker rejected all 576 copies with one flipped bit. The capture ends during a write, which the decoder excludes. |
| [BH1750](https://github.com/sigrokproject/sigrok-dumps/tree/0ad13477abc959d37fc9a5acbd23901c371c9c76/i2c/rohm_bh1750) | Compare Hub's fixed-scale light demo to the [sensor conversion](https://cdn.velleman.eu/downloads/29/infosheets/bh1750fvi-e_datasheet.pdf#page=11) with the recorded mode and measurement time. | At H/69 the two agree at 34 whole lux. At H2/254 the demo would report 188 lux. The adapter flags that scale as incompatible and reports 25.58 nominal lux. |
| [HD44780](https://github.com/sigrokproject/sigrok-dumps/tree/0ad13477abc959d37fc9a5acbd23901c371c9c76/display/hd44780) | Decode the first text written to the display in four recordings. | Recovered `Hello LCD` once and `hello, world!` three times. This checks the text stream only. |

## What the results mean

ShadowDeploy describes a physical Raspberry Pi running QNX with synthetic inputs.
The times above come from its logs. At 41 the recorded receiver got the baseline
output after 195,870 ns. In a **separate negative control**, we changed only the
source on a copy of that receipt. The twin receiver caught the old source even
though the number matched. The 576 bit errors were also injected locally.

[GhostBoard's test selection](https://github.com/Mohit242-bit/ghostboard/blob/2ea014c12ba8f3645022ade24e709cb09e8704e6/tests/realchips/run.py)
identifies the seven public sigrok recordings. We decoded those same captures and
tested Hub's own models. This comparison does not establish a full driver match,
verify physical accuracy, authenticate the board or validate anyone's hardware.

## Repeat the comparison

Run from the project root with Node 22.14+, Python 3.9+ and Git. The sensor
check reads the two Hub models from the pinned `qnx-hub` commit
`b00ebb7a8e107798a7efd4e5488bfc5cc95eabf7` and verifies their SHA-256
digests first. A shallow clone may need that branch's history. The climate
helper is exposed only in memory. The browser demo is unchanged.

Keep all nine inputs in one temporary directory with their original filenames.
For a fresh copy, this optional step fetches only the data files.

```sh
data=$(mktemp -d)
python3 - "$data" <<'PY'
import json, pathlib, sys, urllib.request
root = pathlib.Path(sys.argv[1])
base = "https://raw.githubusercontent.com/"
sources = {
    "sigrokproject/sigrok-dumps/0ad13477abc959d37fc9a5acbd23901c371c9c76/":
        json.loads(pathlib.Path("twins/bench/pins.json").read_text()),
    "SungJaeYu/qnx-shadow-deploy/4aa59639cccf7f4726029c069e544dd00c13f193/docs/evidence/pi4-rollback-demo/":
        ["broker.jsonl", "authority-receipts.txt"],
}
for prefix, files in sources.items():
    for path in files:
        with urllib.request.urlopen(base + prefix + path, timeout=30) as response:
            (root / pathlib.Path(path).name).write_bytes(response.read(1024 * 1024))
PY
```

Both commands check the input hashes before decoding. They exit with a nonzero
status if a check fails. The sensor report explicitly marks where the fixed
scale applies.

```sh
node twins/bench/rollback.mjs "$data"
node twins/bench/chips.mjs "$data"
```

The ordinary test suite needs no downloads or other branches. Run the adapter
tests with `node --test tests/twins-recordings.test.mjs`.

For a separate comparison of the QNX sample library, a public proposal and a
local follow-up, see the [I²C cleanup test](i2c/README.md).
