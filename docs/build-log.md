# Diagnose a QNX build

Open **Build logs** in the local Hub or its standalone HTML page. Paste compiler output into **After** and choose **Analyze logs**. You can also drop one log onto either box or use **Choose file**. Include the lines above the final exit status. If you have the previous build, add it to **Before**.

The browser shows current errors first. Select **After line** or **Before line** to highlight the original output. A location such as `src/events.c:42` identifies the source file and line. Search by file, diagnostic text or build stage. Use **Redacted JSON** to save all the findings, including any hidden by filters. **Clear both** or leaving this view discards the inputs.

## Try an example without an SDK

Choose **Load example** to compare two authored log excerpts. The first stops on a missing `sys/epoll.h` header. The next gets to the link step and reports an unresolved `socket` twice. Check whether the target link includes `-lsocket` after the objects that need it. The remaining warning moved from line 17 to 19.

Expect **1 new · 1 repeated · 1 no longer seen**. This example illustrates the diagnostics. It records no compiler run, application behavior or target result.

## Run from the checkout

```sh
node scripts/build-log.mjs --example
node scripts/build-log.mjs after.log
node scripts/build-log.mjs after.log before.log --json > review.json
node scripts/build-log.mjs - before.log < after.log
```

Put the current log first, then the optional baseline. Use `-` for either input from standard input. The command reads text only. It never runs a command from a log, opens a reported source path or contacts a service. Exit code 0 means the analysis completed, even if it found errors. Exit code 2 indicates an argument or input error. Check the actual build command’s exit status separately.

To produce a real host diagnostic without QNX, run this fixed example with GCC or Clang. The compiler failure is intentional.

```sh
printf 'int main(void) { return missing_name; }\n' | cc -x c -fsyntax-only - 2> host.log
node scripts/build-log.mjs host.log
```

## Read a comparison

Use the same checkout path, target, build options and log verbosity on both runs. A changed absolute root can prevent matching. When possible, compare clean builds. Incremental builds may skip affected files.

| Result | Interpretation |
| --- | --- |
| New | Only in After, or the message, severity, stage or path changed. An earlier failure may have hidden this one. |
| Repeated | Found on both sides. An exact source location takes priority. A moved message matches only if a single unmatched copy remains in the same file on each side. |
| No longer seen | Only in Before. A stopped or shorter build may never have reached this file. Verify the build and run the relevant tests. |

Within a build, identical stage, severity, file, location and message count once. The occurrence count preserves repeats. Log lines and source coordinates start at 1 when the compiler supplies them. The parser recognizes common English qcc, GCC, Clang, GNU ld, LLVM, Apple linker and CMake diagnostics. It removes common terminal coloring, ignores most notes and source excerpts, and uses a generic linker exit only when a specific link error is missing. Parallel output, wrappers, unusual multiline messages and localized diagnostics may be missed or grouped incorrectly. An empty result gives no assurance of success.

Each log can contain up to 4 MiB of UTF-8 text, 100,000 lines and 2,000 distinct diagnostics. Lines over 8,192 characters are skipped and counted. Binary data and Unicode replacement characters are rejected. For larger logs, select comparable excerpts including the first failure from each build.

## Privacy and references

The browser analyzes logs in memory. The terminal display and browser findings can include private paths, messages or other sensitive text. The JSON schema `qnx-hub.build-log.v1` replaces every path with a report-local alias, omits diagnostic strings and source text, and retains categories, numeric locations, counts, comparison status and predefined guidance. The JSON always records `buildOutcome` as `unknown`. Check that the remaining metadata is safe to share.

The checks are suggestions to verify against your installed toolchain. Opening a reference takes you to the publisher’s site.

- [Choose the SDP environment](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.prog/topic/devel_OS_version.html)
- [Check qcc variants, options and link order](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html)
- [Link against libsocket](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.prog/topic/devel_LINKINGYOUR.html)
- [Review poll() behavior](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/poll.html)
- [Cross-compile for QNX with CMake](https://cmake.org/cmake/help/latest/manual/cmake-toolchains.7.html#cross-compiling-for-qnx)
- [Check source dependencies and portability in the Hub](audit.md)
