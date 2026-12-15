# Does a failed close reach both MotorKit commands?

A host-only regression for the Adafruit DC and stepper examples from QNX sample revision `4d3db29`. Both programs exit successfully when cleanup fails, even with the checked PWM API installed. Adding a checked MotorKit destructor and calling it from each command makes that failure visible to a shell.

## Reproduce offline

Use a POSIX host with Node.js 22.14 or newer, Git and a C11 `cc` with pthreads and libm. Keep the sibling `i2c` directory intact. From the extracted kit enter `motorkit`, or from the repository enter `twins/bench/motorkit`. Run

```sh
node check.mjs --verify host.json
```

The runner checks the ten source pins, applies each patch set to fresh temporary copies, compiles ten host binaries, then runs twenty processes. No network, QNX installation, motor or I²C controller is needed. To save a fresh result use `node check.mjs --record new.json`. The destination must be new. Use `node check.mjs --json` to print the full report.

### Host report and license notices

The ZIP includes Hub’s MIT license in `LICENSE-Hub.txt` and the original sample license in `i2c/Apache-2.0.txt`. The [runner](check.mjs) also assembles the ZIP, so adding the MIT notice changed the harness digest. We repeated all 20 host cases on macOS arm64. The source pins, five sets of build inputs and every observation matched the earlier report. Only the harness and overall report digests changed. No QNX guest was involved.

## What changes after a failed close?

The observations below apply to both commands. Each normal close returned zero from the library and the command. The cache was clear and the mutex available on every normal path.

| Source configuration | Cleanup result | Descriptor still cached | Mutex still locked | Command exit |
| --- | ---: | --- | --- | ---: |
| Original samples | 0 | Yes | Yes | 0 |
| PR #13 alone | -4 | Yes | Yes | 0 |
| PR #3 and #13 | -4 | No | No | 0 |
| Both plus the checked PWM API | -4 | No | No | 0 |
| All above plus checked MotorKit callers | -4 | No | No | 1 |

Each DC process issued 79 simulated transfers and each stepper process issued 1,622. The SHA-256 digest of each command's transfer sequence stayed the same across all five versions and both close outcomes. See [CHANGE.md](CHANGE.md) for the local proposal and [NOTICE.md](NOTICE.md) for the source pins and attribution.

## Scope and limits

The fixture compiles each sample's main function, MotorKit, PCA9685 and SMBus code together. It substitutes an in-memory register bank for I²C operations, suppresses delays and sample logging, and uses a private descriptor for `/dev/null`. For each fault it closes that descriptor just before the sample's real POSIX close, which returns `EBADF`. A separate thread probes the mutex after the command returns. The two versions without an explicit mutex initializer receive one for host portability.

The checks cover cleanup propagation, process exits and simulated transfers. They do not establish QNX runtime behavior, device timing, physical motion or a safe motor state. The report hashes bind the observations to the kit inputs and test policy. They provide a reproducibility check, not proof of authorship.
