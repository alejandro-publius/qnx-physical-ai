# Repeat two checks after a QNX library upgrade

The [release comparison](../RELEASES.md) found eight missing JPEG test names and a missing XML test name. We followed the upstream changes and ran the old image and the moved thread group ourselves.

## Check the recorded counts

From the source root with Node.js 22.14+ run the following two commands separately.

~~~sh
node tools/port-review/retest/check.mjs
node tools/port-review/retest/check.mjs --strict
~~~

The first checks the [recorded numbers](../../../web/port-reruns.mjs) and the [observer](observe.c) against their SHA-256 digests. It exits 0 for a consistent record. The second requires an empty standard error stream and exits **1** on these runs. Exit 2 means the inputs could not be verified. Hub keeps this review policy separate from the upstream test verdicts.

| QNX 8.0.0 x86_64 | XML trial | Exit | Reported tests | stderr lines | Failed loads | Entity diagnostics |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 vCPU | 1 | 0 | 500 | 0 | 0 | 0 |
| 1 vCPU | 2 | 0 | 500 | 0 | 0 | 0 |
| 1 vCPU | 3 | 0 | 500 | 21 | 0 | 1 |
| 2 vCPUs | 1 | 0 | 500 | 1,641 | 170 | 100 |
| 2 vCPUs | 2 | 0 | 500 | 1,470 | 154 | 102 |
| 2 vCPUs | 3 | 0 | 500 | 1,242 | 140 | 78 |

Every invocation of `runtest` printed the exact heading for the Catalog and Threads group and both 500-test summaries with no errors. We counted lines containing `I/O warning : failed to load` and `parser error : Entity` separately. A single diagnostic can span multiple lines. [The upstream test](https://github.com/GNOME/libxml2/blob/96498992efa48d52b0e8b83058bd88dbdaf153c1/runtest.c#L4874-L4900) checks whether the parser returned a document. The numbers here do not establish how many documents were affected, why diagnostics appeared or whether a different QNX build would behave the same way. A Linux x86_64 control also produced diagnostics.

For libjpeg-turbo each boot ran `cjpeg` and `cjpeg-static` at both precisions. Each 8-bit encoding was 5,449 bytes. Each 12-bit encoding was 12,402 bytes. The upstream `md5cmp` accepted each earlier reference and rejected an all-zero digest with exit 255. MD5 here reproduces the upstream fixture comparison. The archive and input pins use SHA-256.

Only the numeric observations are included. The guest images, binaries and raw console logs stay local. The numbers were transcribed from the observer. The offline check can detect changes to the record but cannot authenticate its origin. To obtain your own logs, repeat the build below.

## Build the two upstream releases

Use Bash on Linux x86_64 with CMake 3.31.6, Make, a C compiler, Python 3, Node.js 22.14+, curl, tar, file and GNU coreutils. Work in a private directory without spaces. Start in the repository root.

~~~sh
kit="$PWD/tools/port-review/retest"
work=$(mktemp -d)
cd "$work"
bash "$kit/fetch.sh"
~~~

This fetches the GitHub source archives for [libjpeg-turbo 3.2.1](https://github.com/libjpeg-turbo/libjpeg-turbo/tree/7b4993786d856cbccabfc0ed2f923ba000e326cc) and [libxml2 2.15.4](https://github.com/GNOME/libxml2/tree/96498992efa48d52b0e8b83058bd88dbdaf153c1). You can instead supply those files as `downloads/jpeg.tar.gz` and `downloads/xml.tar.gz`. The [build](build.sh) verifies both archives before unpacking them and pins `testorig.ppm`. The source trees are unmodified. SIMD and TurboJPEG are disabled. libxml2 is static with threads and catalog enabled, without iconv, modules or zlib.

### QNX 8 guest

Use a licensed QNX SDP 8.0 installation with `mkqnximage`, the x86_64 QEMU target components, `qcc -Vgcc_ntox86_64` (GCC 12.2.0 in our run) and `qemu-system-x86_64` (8.2 with TCG). Adjust the SDP location. Run in the same shell and work directory.

~~~sh
source "$HOME/qnx800/qnxsdp-env.sh"
bash "$kit/build.sh" qnx
bash "$kit/image.sh"
bash "$kit/record.sh"
~~~

The build checks the shared and static dependencies. The [image](image.sh) includes the thread fixtures with their directory structure intact. [The runner](record.sh) boots the same image twice using temporary disks, no network and one or two virtual CPUs. Each boot writes the suite digest before and after the results. It runs the JPEG checks once and starts three new `runtest` processes. Our recordings used the same build and boot steps with the SDK and QEMU in separate Linux containers.

To inspect an individual file, replace `path/to/1.log` with the path in the printed recording directory.

~~~sh
node "$kit/check.mjs" --input path/to/1.log --strict
~~~

To compare **all** counts with the corresponding recorded boot use `--compare` instead of `--strict`. The diagnostic counts may vary with scheduling. A different count makes that exact comparison exit 2. It does not imply a regression.

### Linux control

Start with a new work directory and repeat the download step. Do this outside the QNX SDK shell.

~~~sh
bash "$kit/build.sh" host
(cd suite && LD_LIBRARY_PATH="$PWD" ./observe) > host.txt
node "$kit/check.mjs" --input host.txt
~~~

The browser can read either file. Open [the tour](../../../QNX-Hub-Guided-Tour.html) locally, exit the tour and go to **Compare test results → Public projects**. Pick **libjpeg-turbo** or **libxml2**. Expand **How to reproduce this comparison** and select the file. A local result appears under the saved comparison. Neither input is uploaded.
