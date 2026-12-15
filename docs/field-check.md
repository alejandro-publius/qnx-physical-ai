# How well does the catalog cover real source?

The [expanded check](../tools/probe-matrix/SOURCES.md) includes these five files and 14 more. You can now repeat the scan with one command and find ten QNX recordings for each suggested set of tests.

We used five individual public translation units from four projects as a convenience sample. The [input manifest](field-check.json) pins their commit and Git blob IDs. We checked the blob IDs, read source as text, ran the matcher and compiled workflow bundles targeting x86_64 and aarch64le. We did not compile or run those applications. These results describe the matcher, not the quality of the projects or their authors' endorsement.

| Public input | Top preset | Fit | Custom probes |
| --- | --- | ---: | --- |
| [Marc-Dvci/rmw_qnx · ros2graphd.cpp](https://github.com/Marc-Dvci/rmw_qnx/blob/d2fccc0c44ea92175ee7a70bbf79e98393799330/rmw_qnx/src/ros2graphd.cpp) | `message-reply` | 67% | `shm`, `ipc` |
| [Marc-Dvci/rmw_qnx · pinv.c](https://github.com/Marc-Dvci/rmw_qnx/blob/d2fccc0c44ea92175ee7a70bbf79e98393799330/bench/pinv/pinv.c) | `board-bringup` | 67% | `clock`, `shm`, `ipc` |
| [Mohit242-bit/ghostboard · ipc.c](https://github.com/Mohit242-bit/ghostboard/blob/3cfa716826b7719ee046d9ca1b62d3ad06ef5af6/src/ghostd/ipc.c) | `message-reply` | 100% | `ipc` |
| [Anshul-bajaj17/trimaran · main.c](https://github.com/Anshul-bajaj17/trimaran/blob/9e0f0c9e3abe25e23a00773f4f997765b90c4f48/src/proxy/main.c) | `board-bringup` | 50% | `mutex`, `pulse` |
| [LSUDOKO/tactile-qnx · mtouch_virtio.c](https://github.com/LSUDOKO/tactile-qnx/blob/60a6f7bb704dabf97d0e14685ad3d9384c164dc8/src/mtouch_virtio.c) | `pulse-delivery` | 100% | `clock`, `pulse` |

A preset exactly covered two of five files. The other three are why **Build from code** composes the union of the API families it sees. For example, the proxy uses mutexes and pulses. Board bring-up includes both plus four unused probes. The generated workflow selects just the two that matched.

Fit is the rounded Sørensen–Dice similarity of two sets. For a preset with six steps that includes both detected API families, twice the intersection divided by the combined set sizes gives 4/8, or 50%. This is a ranking score. It does not measure execution coverage or portability.

## Reproduce one case

In a checkout with the matching source revision, compare the scanner output against the manifest. For example, from QNX Hub with a sibling checkout of GhostBoard at the revision above, run

```bash
git hash-object ../ghostboard/src/ghostd/ipc.c
node hub.mjs match ../ghostboard/src/ghostd/ipc.c
node hub.mjs suggest ../ghostboard/src/ghostd/ipc.c > /tmp/hub-ipc-recipe.json
node hub.mjs check
```

Use a fresh destination for your own recipe. Check that `MsgReceive` and `MsgReply` lead to the `ipc` probe. A workflow checks the selected OS operations independently. It cannot determine whether the original application's protocol is correct. The scanner skips comments and string literals but cannot evaluate macros, build flags, conditional compilation or runtime call paths. Keep a human in the loop when selecting probes.
