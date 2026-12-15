# Would the LCD test catch a change in another QNX driver?

**Yes, at the size check.** One register byte plus one data byte distinguishes a real change in [Waterloo Robotics’ QNX I²C driver](https://github.com/uwrobotics/qnx-i2c-multi-device). The check allowed that request, blocked it for two sampled revisions and allowed it again after the project’s [November 1, 2025 fix](https://github.com/uwrobotics/qnx-i2c-multi-device/commit/c054a6e58e14c00b1514d99d9100a7716f6d8ff9). Three other Hub requests pass the size check throughout.

Two days later, the project’s [MPU6050 setup](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/f992eea20fd7b99ccf9576afde9cbc529501b85f/main.cpp#L447-L478) used this same request shape four times. Each site supplies one data byte through a [helper that sets the payload size](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/f992eea20fd7b99ccf9576afde9cbc529501b85f/main.cpp#L116-L123). Each discards the write result. This makes the size check relevant to a concrete caller even though the project uses a different C++ API and Hub [withholds its C patch](../../docs/modified-copies.md).

This is a retrospective source study. The project’s own change and caller predate this review. There is no evidence its developers used Hub. We never built or ran their code.

## Check the result offline

From the full Hub source tree with Node.js 22.14 or newer, run

```sh
node tools/field-transfer/replay.mjs verify
node --test tools/field-transfer/replay.test.mjs
```

The verifier checks the saved observations, the Hub source references and two LCD recording rows. It recomputes the selected request and all 24 size decisions. The [receipt](receipt.json) contains numeric observations, line references, hashes and results. [The pins](pins.json) give the public paths, full commits, UTC dates, Git blobs and SHA-256 hashes. These checks detect drift. To verify the observations against the external source, follow the separate procedure below.

| Driver revision | Change or comparison | Register + 1 data byte | Other three requests |
| --- | --- | --- | --- |
| [38277e4](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/38277e4824e2b015d4152ca29a6d771eefddda4b/i2c_host.cpp#L301-L335) | Block write support | Allowed | Allowed |
| [6454e9b](https://github.com/uwrobotics/qnx-i2c-multi-device/commit/6454e9ba4714f4c5f793d41e730c7c46741d92e6) | Different spelling of the same byte offset | Allowed | Allowed |
| [e17a4ae](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/e17a4ae4409f6ade72882b82a629e4d531c30182/i2c_host.cpp#L323-L356) | Register branch raises the minimum payload to two | Blocked | Allowed |
| [573a584](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/573a584cf0bf5302d48ad578c3e03e48f4633e8a/i2c_host.cpp#L325-L358) | Parent of the fix | Blocked | Allowed |
| [c054a6e](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/c054a6e58e14c00b1514d99d9100a7716f6d8ff9/i2c_host.cpp#L317-L345) | Removes both minimum checks | Allowed | Allowed |
| [f992eea](https://github.com/uwrobotics/qnx-i2c-multi-device/blob/f992eea20fd7b99ccf9576afde9cbc529501b85f/src/i2c_host.cpp#L321-L349) | Later driver paired with the MPU6050 example | Allowed | Allowed |

“Allowed” means only that this size condition does not reject the request. The number printed after it is the intended message length in bytes, including a register byte when present. The code can still fail to connect, allocate memory or complete the transfer. The four later sites describe one shared operation. Applying their shape to earlier revisions is a counterfactual comparison.

## Why this request distinguishes the change

1. Hub’s [LCD service](../../lcd/service.c) checks a two-byte message with register zero and one byte of data. The [two-vCPU](../../lcd/evidence/qnx2.txt) and [four-vCPU](../../lcd/evidence/qnx4.txt) QNX 8 x86_64 recordings each have a clean run of 7,794 accepted writes with checksum `cc475495`. Hub’s [independent stream model](../../lcd/stream.mjs) reproduces that count and checksum. We count a single operation shape. Only Hub’s LCD client ran in these guest recordings.
2. Three controls come from the [BH1750](../../twins/bench/i2c/sources/program4.c) direct one-byte command, [SHT3x](../../twins/bench/i2c/sources/program7.c) direct two-byte command and [PCA9685](../../twins/bench/i2c/sources/pca9685.c) four-byte register write. This separates payload size from total message length. The SHT3x request also totals two bytes but has no register.
3. The selector sees only the first three driver observations and the four Hub requests. It requires one request that survives the offset refactor and then becomes blocked. The LCD request is the sole match. The register branch checks **payload** length and adds the address separately. Counting the address twice hides the change.
4. Apply that request unchanged to the next three snapshots. In source replay mode the checker independently removes the two constants and both size checks, including adjacent blank lines, from `573a584`. The resulting bytes match the entire file at `c054a6e`. It also checks all four write sites in the later demo. These are [nine commits after the fix](https://github.com/uwrobotics/qnx-i2c-multi-device/compare/c054a6e58e14c00b1514d99d9100a7716f6d8ff9...f992eea20fd7b99ccf9576afde9cbc529501b85f).

The author inspected the history when choosing this example. Separating early and late inputs in the algorithm does not make the study blind or prospective. The tests include a narrower hypothetical change that keeps a one-byte minimum. It produces the same results on every nonempty probe. This study cannot justify removing all checks or decide the correct behavior for empty writes. It gives no failure rate, hardware result or evidence of endorsement.

## Repeat against the public files

The read-only checker accepts a folder of seven regular files named as in `pins.json`. It requires both hashes on each input before interpreting any source. It checks only these reviewed layouts and never executes the files. If you have the files, pass their folder to `node tools/field-transfer/replay.mjs replay DIRECTORY`.

To obtain the inputs from a local clone, the following commands read exact Git objects into a fresh temporary directory. The clone must contain the full history. A bare clone works. The clone command fetches the public repository into the temporary directory. To use your own clone, omit that command and substitute its path for the first argument after the dash on the Node command.

```sh
snapshots=$(mktemp -d)
git clone --bare https://github.com/uwrobotics/qnx-i2c-multi-device.git "$snapshots/waterloo.git"
node --input-type=module - "$snapshots/waterloo.git" "$snapshots" <<'NODE'
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [repo, out] = process.argv.slice(2);
const {inputs} = JSON.parse(readFileSync('tools/field-transfer/pins.json'));
for (const {ref, path, name} of inputs) {
  const data = execFileSync('git', ['--no-replace-objects', '-C', repo, 'cat-file', 'blob', ref + ':' + path]);
  writeFileSync(join(out, name), data, {flag: 'wx'});
}
NODE
node tools/field-transfer/replay.mjs replay "$snapshots"
```

For the original study we retrieved the seven file blobs through GitHub and checked ancestry with its commit comparisons. The first five snapshots are consecutive. The replay compares file contents and leaves ancestry verification separate. From the bare clone, `git -C "$snapshots/waterloo.git" log --oneline --ancestry-path 38277e4..c054a6e` shows the four steps through the fix. Keep third-party files outside any Hub distribution.
