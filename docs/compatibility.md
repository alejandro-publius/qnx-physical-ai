# Review a file with no matching probes

A C application can select different code for QNX while making none of the calls in the workflow registry. Use `inspect` to locate target checks and headers. Use `match` to find calls that the Hub can measure.

From the repository root, try the two checks on [mailbox.c](../examples/mailbox.c).

```sh
node hub.mjs inspect examples/mailbox.c
node hub.mjs match examples/mailbox.c
```

The first command flags `sys/neutrino.h` on line 7. The second finds five calls and recommends the mailbox workflow. A header alone never adds a probe to a workflow.

## Read the findings

| Finding | What to check |
| --- | --- |
| `hardware-header` | Review the GPIO, I²C, SPI or LED interface in the QNX Raspberry Pi samples. A header gives a [device test idea](display-lab.md). It does not establish that a device is connected or add an OS probe. |
| `qnx-conditional` | Compare the branches guarded by `__QNX__` or `__QNXNTO__` with the preprocessed output for your target. QNX SDP 8 [marks the second macro deprecated](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/manifests.html). |
| `qnx-header` | Confirm the selected SDK includes the named header. Build the file with your project's target compiler flags. See the [QNX resource manager example](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.resmgr/topic/signals_Sample_interrupts.html). |
| `linux-header` | Check which platform uses the header, such as [sys/epoll.h](https://man7.org/linux/man-pages/man2/epoll_create.2.html). It may be guarded or supplied by the project. Confirm availability in the target build before changing any code. |

## A real example

The [Sorting Line Test Lab controller](https://github.com/mifnaufal/Hackaton-Conveyor/blob/a2832762d2d79f5f2fb718522dd633865f1522b3/controller/controller.c#L17) includes standard C headers and uses `__QNXNTO__` to choose a platform label. The pinned file produced one conditional finding at line 17 and zero matched calls. To repeat the check with that revision in a sibling checkout, run

```sh
source_file=../Hackaton-Conveyor/controller/controller.c
git hash-object "$source_file"
node hub.mjs inspect "$source_file"
node hub.mjs match "$source_file"
```

The file's Git blob ID is `f1fcb21bdd44e05b391118f24cbbcc66a6f6a908`. We scanned the file as text. Testing the controller's decisions would require running the application against known inputs and checking its outputs.

## Limits

[inspectCompatibility](../web/match.mjs) takes the same `[{path, text}]` input as the source matcher. It returns up to 24 findings in source order, each with `path`, the first physical `line` of the directive, `kind`, `label` and `detail`. Repeated labels within one file appear once.

This is a lexical review of selected macros and a short list of literal header names. It skips comments and literal contents, except for recognized quoted includes. It cannot resolve build flags, computed include paths, transitive headers or active branches. Inactive code may appear. An empty result gives no assurance that a project compiles or behaves correctly on QNX.
