# Check a library before you build

Open **Explore libraries → Check results**. The default view shows the December 14, 2026 run on **QNX OS 8.0.0 in QEMU (x86_64)**. All 12 cases across four libraries matched the expected results. A separate control delivered one event and suppressed a duplicate.

| Library | QNX guest | Mac (ARM64) | QNX 8.0.3 x86_64 index | Cases per run |
| --- | --- | --- | --- | --- |
| SQLite | 3.50.4 | 3.43.2 | 3.51.0-r1 | 4 |
| zlib | 1.2.13 | 1.2.12 | 1.3.1-r0 | 3 |
| libcurl | 8.8.0 | 8.7.1 | 8.15.0-r2 | 3 |
| libpng | 1.6.58 | 1.6.58 | 1.6.50-r1 | 2 |

The guest and Mac columns show the versions reported at runtime. The index column records the December 14 snapshot of the [core](https://repo.oss.qnx.com/8.0.3/core/x86_64/) and [extra](https://repo.oss.qnx.com/8.0.3/extra/x86_64/) repositories. A listing cannot identify the package used in a run. These results cover Hub’s C probes. Physical boards and the applications cited below were outside the test.

## Review a set of results

Choose **Try Mac results** to see the same cases on the Mac. For your own results, choose a target and import the files together, one `.txt` per test. Hub flags duplicates, incomplete output, mixed platforms and different QNX releases. **Download review** saves a Markdown summary with source digests, versions, results and outstanding tests. It omits filenames, machine names and raw logs.

To replay the guest recording offline, use Node.js 22.14 or later from the full Hub source directory.

~~~sh
node ports/guest/recording.mjs
~~~

The [replay](../ports/guest/README.md) checks the saved build manifest, source digests and case results from one boot. It needs no SDK or VM. Separately imported files cannot establish that they came from the same boot.

## Find a library in source

Open **Explore libraries** on the home page. Select **Try OpenCV**. The recorded source check looks at the [PNG decoder in OpenCV 4.10.0](https://github.com/opencv/opencv/blob/71d3237a093b60a27601c20e9ee6c3e52154e8b1/modules/imgcodecs/src/grfmt_png.cpp#L61-L62). The decoder includes `png.h` and `zlib.h` on consecutive lines.

The QNX 8.0.3 [x86_64 index](https://repo.oss.qnx.com/8.0.3/extra/x86_64/) lists libpng 1.6.50-r1. The [AArch64 index](https://repo.oss.qnx.com/8.0.3/extra/aarch64/) and [recipe](https://github.com/qnx-ports/aports/blob/2e824ad63713f92cb6bcfc24a2f80cc398796694/extra/libpng/APKBUILD) list r2. The [AArch64 core index](https://repo.oss.qnx.com/8.0.3/core/aarch64/) lists zlib-ng separately and has no package named zlib. Check which implementation provides the required headers and symbols in your target sysroot. A missing exact name or a revision difference is a reason to check the build. Neither establishes incompatibility.

Select **zlib** and try an incomplete compressed batch. Move the cut point, try a bad checksum, then choose **Complete**. The browser delivers all 18 bytes only for the complete input. In both recorded C tests, one consumer released 12 bytes from the incomplete batch. The consumer that waited for the end of the stream released zero.

## Check your own project

Use **Choose source files** to select C or C++ source, headers, CMake files or makefiles. The browser shows the first reference for each recognized library, with the source line and a link to the test. The scan stays in the tab. In a checkout, try the equivalent command on an example shipped here.

~~~sh
node ports/inspect.mjs --arch aarch64 ports/zlib/probe.c ports/sqlite/probe.c
node ports/inspect.mjs --arch x86_64 --json ports/libpng/probe.c
~~~

Pass `--strict` to return 1 if a recognized library has no matching listing, if its revision differs from the pinned recipe, or if the scan recognizes nothing. A successful scan returns 0. File and usage errors return 2. The scanner does not resolve includes recursively, evaluate CMake, select all conditional branches correctly or check installed binaries. A matching revision is a catalog result only. Use the target toolchain for a build decision.

## Check the recorded references

These references show where independent projects use the libraries. They provide no evidence that those projects use Hub or have run these checks. The four upstream files stay outside the distribution.

| Release and file | References observed | Verification command for an exact copy |
| --- | --- | --- |
| [OpenCV 4.10.0](https://github.com/opencv/opencv/blob/71d3237a093b60a27601c20e9ee6c3e52154e8b1/modules/imgcodecs/src/grfmt_png.cpp#L61-L62) | png.h at 61 and zlib.h at 62 | `node ports/reference.mjs libpng grfmt_png.cpp` |
| [CPython 3.13.0](https://github.com/python/cpython/blob/60403a5409ff2c3f3b07dd2ca91a7a3e096839c7/Modules/_sqlite/connection.h#L32) | sqlite3.h at 32 | `node ports/reference.mjs sqlite connection.h` |
| [Git 2.48.0](https://github.com/git/git/blob/fbe8d3079d4a96aeb4e4529cc93cc0043b759a05/http.h#L8) | curl/curl.h at 8 | `node ports/reference.mjs curl http.h` |
| [Node.js 22.14.0](https://github.com/nodejs/node/blob/5d2feb257bcee090e57900eb51720171a6aa92f3/src/node_zlib.cc#L37) | zlib.h at 37 | `node ports/reference.mjs zlib node_zlib.cc` |

Use raw bytes from the linked commit and replace each filename with the path to your local copy. The command checks the SHA-256, Git blob identifier and all recognized references without executing the file. See the [reference list](../web/port-references.mjs) for paths and digests.

## Reproduce a library test

Select a library and choose **Download test kit**. Extract the ZIP. Each kit includes `ports/<id>/qnx.txt` and `ports/<id>/host.txt`. With Node.js 22.14 or later, you can verify both recordings without a compiler. For example, run these commands from the SQLite kit root.

~~~sh
node ports/check.mjs sqlite --verify ports/sqlite/qnx.txt --require qnx-x86_64
node ports/check.mjs sqlite --verify ports/sqlite/host.txt --require host
~~~

For a fresh host run, install a C11 compiler and the matching development package. The libpng example also uses pkg-config. Run the following from the kit root or the full checkout.

~~~sh
node ports/check.mjs sqlite > result.txt
node ports/check.mjs sqlite --verify result.txt --require host
~~~

The first command compiles and runs Hub’s probe in a temporary directory. The second checks its text output. From the full checkout, run `HUB_PORT_INTEGRATION=1 node --test tests/ports-live.test.mjs` to exercise all four probes on a configured host.

For a QNX run, source the QNX SDP 8 environment on a supported development host. Provide matching headers and libraries in your SDK or point `QNX_PORT_PREFIX` at a target prefix with include and lib directories. For example, build for a QNX 8 x86_64 guest with the GCC variant of qcc.

~~~sh
node ports/check.mjs sqlite --build-qnx x86_64 sqlite-check
~~~

Transfer the executable to the matching guest or board with the required runtime libraries. Run `./sqlite-check > result.txt` on the target. Bring the text file back to the host. Open it with **Check result** on the SQLite page or use the command below.

~~~sh
node ports/check.mjs sqlite --verify result.txt --require qnx-x86_64
~~~

Use `aarch64` and `qnx-aarch64` for an ARM64 target. The check compares the two C source files, library identity, reported OS, architecture and every expected row. The reported runtime version can differ from the package index. The text cannot establish who ran the probe, that the file is authentic, or which binary package supplied the library. Run trusted code on your own target before relying on a result.

## What each test covers

Use **Upstream test notes** on each library page to review package tests and exclusions independently. The [source links](../web/port-upstream.mjs) point to the original reports and recipes. A Python integration test can cover a library indirectly without establishing its exact engine version.

| Library | Application problem | Upstream terms |
| --- | --- | --- |
| [SQLite](../ports/sqlite/README.md) | Roll back an incomplete event, then retry and handle a duplicate in memory | [Public domain dedication](https://www.sqlite.org/copyright.html) |
| [zlib](../ports/zlib/README.md) | Keep partial or corrupt telemetry out of the published batch | [zlib license](https://zlib.net/zlib_license.html) |
| [libpng](../ports/libpng/README.md) | Wait for the end of the image before publishing pixels | [libpng license](https://www.libpng.org/pub/png/src/libpng-LICENSE.txt) |
| [libcurl](../ports/curl/README.md) | Resolve a location relative to the full request URL without sending a request | [curl license](https://curl.se/docs/copyright.html) |

These examples run original MIT-licensed application code against separately installed libraries. The kits contain no upstream library sources, vendor binaries, credentials or QNX SDK. Review the actual version, notices and license of any dependency you redistribute.
