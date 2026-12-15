# Where the QNX I²C sample turns up

On December 14, 2026, we verified that **four other public repositories contain six byte-for-byte copies** of the [QNX sample library at `4d3db29`](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/rpi_i2c.c#L280-L292). Three programs in one repository call `smbus_cleanup` and return success without checking the result. This is why a reviewer needs to check the caller as well as the library.

## Evidence at pinned commits

| Public repository | Matching library | What the repository shows |
| --- | --- | --- |
| 2025F-COMP3106/project-group-151 | [`src/common/rpi_i2c/rpi_i2c.c`](https://github.com/2025F-COMP3106/project-group-151/blob/340a75cc7dc6fa04b60199e3363f6059cd91921c/src/common/rpi_i2c/rpi_i2c.c#L280-L292) | The [sensor node build](https://github.com/2025F-COMP3106/project-group-151/blob/340a75cc7dc6fa04b60199e3363f6059cd91921c/src/scuttle_sensors/CMakeLists.txt#L13-L23) includes this file directly. Its [temperature reading](https://github.com/2025F-COMP3106/project-group-151/blob/340a75cc7dc6fa04b60199e3363f6059cd91921c/src/scuttle_sensors/src/sensors_node.cpp#L150-L161) calls the library to request and read six bytes. This establishes integration of the I²C code. |
| VActTechnologies/QNX_Projects | [`lcd-1602/src/rpi_i2c.c`](https://github.com/VActTechnologies/QNX_Projects/blob/31485c4f5e2939fa5c1baa7792ef25aeddae86b5/lcd-1602/src/rpi_i2c.c#L280-L292) | The [LCD caller](https://github.com/VActTechnologies/QNX_Projects/blob/31485c4f5e2939fa5c1baa7792ef25aeddae86b5/lcd-1602/src/lcd-1602.c#L48-L52) ignores the cleanup result and returns zero. |
| VActTechnologies/QNX_Projects | [`llight_sensor/src/rpi_i2c.c`](https://github.com/VActTechnologies/QNX_Projects/blob/31485c4f5e2939fa5c1baa7792ef25aeddae86b5/llight_sensor/src/rpi_i2c.c#L280-L292) | The [light sensor caller](https://github.com/VActTechnologies/QNX_Projects/blob/31485c4f5e2939fa5c1baa7792ef25aeddae86b5/llight_sensor/src/llight_sensor.c#L75-L79) does the same. |
| VActTechnologies/QNX_Projects | [`tempraturehumidity/src/rpi_i2c.c`](https://github.com/VActTechnologies/QNX_Projects/blob/31485c4f5e2939fa5c1baa7792ef25aeddae86b5/tempraturehumidity/src/rpi_i2c.c#L280-L292) | The [temperature and humidity caller](https://github.com/VActTechnologies/QNX_Projects/blob/31485c4f5e2939fa5c1baa7792ef25aeddae86b5/tempraturehumidity/src/tempraturehumidity.c#L140-L144) does the same. |
| Tarangrana/cosc3407-fire-evac-qnx | [`hardware-component-samples/common/rpi_i2c/rpi_i2c.c`](https://github.com/Tarangrana/cosc3407-fire-evac-qnx/blob/1f5c4e81a93d8c090f189af2e93049653169e5dc/hardware-component-samples/common/rpi_i2c/rpi_i2c.c#L280-L292) | The [top-level build](https://github.com/Tarangrana/cosc3407-fire-evac-qnx/blob/1f5c4e81a93d8c090f189af2e93049653169e5dc/Makefile#L55-L61) invokes the library build. |
| Chaitanya84/QNX_Practice | [`hardware-component-samples/common/rpi_i2c/rpi_i2c.c`](https://github.com/Chaitanya84/QNX_Practice/blob/7496974fd9890f5b4898b7c0f138c979ebedaa46/hardware-component-samples/common/rpi_i2c/rpi_i2c.c#L280-L292) | We confirmed the file is present. We did not establish that the application builds or calls it. |

## Which callers also match?

Two of the four repositories contain the same five inputs under `hardware-component-samples/`. We checked the LCD 1602, BH1750 and SHT3x clients, their shared header and the library at the commits listed above. Each of these three clients can use the corresponding caller change. The repository’s other programs and build settings remain outside the comparison.

The three VActTechnologies callers differ from the archived QNX inputs. Hub now recognizes these versions separately. It requires the exact caller, library and two header copies for each directory. A missing header, a new comment or a line-ending change withholds that caller edit. A matched library can still receive the library changes on its own. The sensor node in project-group-151 has its own application logic and receives a library-only proposal.

## Three downstream programs on QNX, macOS and Linux

We took the 12 files from VActTechnologies at `31485c4`, verified each against its Git blob and used Hub to propose six edits. The harness compiled the three complete callers with the relevant I²C functions. It tested the originals, then just the library edits, then the six-file patch. Git applied the patch to temporary copies. The downloaded files were unchanged.

| Failed close | Cleanup result | Program exit | Test reads again |
| --- | ---: | ---: | --- |
| Original | 0 | 0 | Skipped |
| Both library changes | −4 | 0 | 73 |
| Library and caller changes | −4 | 1 | 73 |

All three programs produced the same sequence, and all nine clean closes exited 0. On QNX OS 8.0.0 x86_64 under QEMU we stopped the virtual I²C resource manager before cleanup. On macOS arm64 and Linux x86_64 the test closed the descriptor early. The harness made the follow-up read. We tested these callers in isolation with simulated transfers.

From the Hub root or an extracted kit, run `node scripts/field-qnx.mjs verify` to compare all 18 observations in the [QNX summary](../twins/bench/field/qnx.json) with the macOS and Linux results. With a C11 compiler, run `node scripts/field-bench.mjs run QNX_Projects fresh.json` on the pinned checkout. Keep the original CRLF endings in the three callers. Hub checks the source bytes before compiling anything. See the [test protocol](../twins/bench/field/protocol.md) and [host result](../twins/bench/field/host.json).

In the offline reviewer choose **View 3 downstream callers** and switch between **Library fixes** and **Library and caller fixes**. The public example menu reconstructs just the three matching library files. Select a complete source folder for the six-file proposal. The offline HTML contains the observations and hashes. The three external caller files remain in their original repository.

[Follow the five-file exercise](copy-codelab.md) to reproduce the proposal and then make a local change. The automated test checks each reconstructed layout with Git, confirms that the resulting source matches the intended fixes, and reverses the patch. These are checks on matching source files. They do not exercise the downstream applications.

## How to verify

[The manifest](reuse.json) lists the repository, full commit and exact paths for each match. For every listed path we read the file at that commit through GitHub, compared its Git blob ID and compared its complete contents with the upstream file. The [Hub reference](../twins/bench/i2c/sources/upstream.c) also matches. The ID covers the file bytes, independent of the folder name and commit.

From the Hub checkout, run `git hash-object twins/bench/i2c/sources/upstream.c`. In a local clone of a listed repository, run `git rev-parse '<commit>:<path>'` using the full commit and path from the manifest. Both commands should print `649edff939997baffec5324f7068b7a55e2a32e5`.

## What the numbers mean

This is a small sample of public source reuse. Each repository appeared in GitHub's `fork:false` search. Direct GitHub forks were excluded. The six paths represent **one distinct library implementation**. A copied tree can share history outside GitHub's fork network.

The isolated runs demonstrate the behavior of three specific callers. We have no evidence of a deployed failure, adoption by the project authors or an accepted upstream change. The separate [QNX sample measurements](../twins/bench/i2c/recovery/README.md) apply to the particular sample builds tested in Hub. A matching library alone cannot establish the behavior of another caller.
