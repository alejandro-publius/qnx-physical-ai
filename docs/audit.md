# Review a C/C++ port to QNX 8.0

Open [Compatibility](http://127.0.0.1:4173/#audit) in the local Hub. Choose **Load demo** to compare two small telemetry revisions. The new build requests OpenSSL 3.0 instead of 1.1 and adds native CPU tuning. Check which platform the compiler will actually target. The version in a project file describes a request. Only the resolved build can establish which library it uses.

Choose **Folder** under **After** to inspect your checkout. The first local scan replaces the example. Choose the corresponding **Before** folder to compare. Keep both roots at the same depth so paths line up. Use **Files** for a few files with distinct names. **Export JSON** saves the complete findings even when a filter is active.

## Compare GitHub source ZIPs

1. Download the source ZIP for each revision. Drop the older ZIP on **Before** and the newer one on **After**, or use each side’s **ZIP** button. A single ZIP also works for a one-off review.
2. Check the file counts and any **Partial scan** warning. Hub removes one common top-level folder, so `app-v1/src/main.c` and `app-v2/src/main.c` both become `src/main.c`. Hub validates top-level Finder metadata (`__MACOSX/` and `.DS_Store`) and ignores it when matching project paths. To compare against a checkout, choose the folder containing `src`.
3. Check **Added** and **Removed**, then review **Dependencies** for changed requirements. Use **Load project** to return to a bundled project comparison when available.

To try this with two local revisions, run these commands in a checkout with both commits available. Open the two resulting files in Compatibility.

```sh
git archive --format=zip --prefix=app-before/ HEAD~1 > before.zip
git archive --format=zip --prefix=app-after/ HEAD > after.zip
```

The [ZIP reader](../web/source-zip.mjs) works in the browser, including the standalone page. It never writes files to disk. Choose one unencrypted, single-volume ZIP per side with stored or deflated files. The limits are 32 MiB per archive, 128 MiB of declared expanded data, 20,000 entries, a 4 MiB central directory and 32 directory levels below the project root. Only supported files within the scan budgets are read. Hub checks their expanded lengths and CRCs. It leaves nested archives, excluded directories and oversized files unopened.

Hub rejects ZIP64, links, special files, conflicting names, unsafe paths and inconsistent headers. A failed import leaves the previous revision in place. For a large project or a browser without raw deflate support, select the corresponding source folders instead. Compare only files included in both snapshots. Archive rules can omit tracked files, and a ZIP alone cannot establish which commit produced it.

## Run locally from the Hub checkout

```sh
node hub.mjs audit examples
node scripts/audit.mjs examples --json
node hub.mjs audit ../app-current ../app-baseline --json > changes.json
```

The current tree comes first on the command line. The [mailbox example](../examples/mailbox.c) yields one information item for `sys/neutrino.h` at line 7. Message and pulse calls suggest two independent probes. Run **Export recipe** or **Open in Builder** to review the steps. Both require a [prepared QNX runner](runner.md). Neither exercises your application protocol.

To reproduce a dependency change without a second checkout, run the following in a shell.

```sh
lab=$(mktemp -d)
mkdir "$lab/before" "$lab/after"
printf '%s\n' 'find_package(OpenSSL 1.1 REQUIRED)' > "$lab/before/CMakeLists.txt"
printf '%s\n' 'find_package(OpenSSL 3.0 REQUIRED)' > "$lab/after/CMakeLists.txt"
node scripts/audit.mjs "$lab/after" "$lab/before"
```

Expect one retained dependency finding and one changed version request. The finding follows the package across line edits. The dependency comparison shows what changed.

## Compare two Git commits without checking them out

The Git command takes **before, then after**. Use two distinct full lowercase commit IDs in a local Git working tree. For example, from a Hub checkout with both revisions available, run

```sh
before=$(git rev-parse HEAD~2)
after=$(git rev-parse HEAD)
node scripts/audit-git.mjs . "$before" "$after"
node scripts/audit-git.mjs . "$before" "$after" --json > committed-changes.json
```

The command reads each tree independently. A shallow checkout works when both commits, trees and selected blobs are present. No ancestry relationship is required. The command skips the index and working files, so staged, untracked and unsaved edits do not appear. Use the directory command for a working copy.

The [reader](../lib/audit-git.mjs) accepts SHA-1 and SHA-256 repositories. It lists tracked paths and reads raw regular blobs in batches. It disables replacement objects, hooks, filesystem monitors and transport protocols. It uses no checkout, archive, external filter or package resolver. Missing objects fail locally with status 2.

Git JSON adds `revisions.before` and `revisions.after` to the same `{before, after, delta}` reports. Check `delta.incomplete` first. Symlinks, submodules, LFS pointers, binary data, invalid UTF-8 source and files over 1 MiB appear in `skipped`. Empty or truncated scans also mark the comparison incomplete. Each endpoint is limited to 500 candidate files and 8 MiB of selected blobs, including repeated blobs at different paths. Exceeding these totals, the 32-directory depth, 20,000 tracked entries, 4 MiB tree listing, 1 MiB commit object or an 8-second Git command timeout stops the scan.

For one reproducible Hub comparison, use `a5d2ff9b7c908be2d564b95c6215ba84cfd53b29` and `09b56eac95a9cc2bb74969ffc58161a1d23f4b1e` if both are available. Scanned files increased from two to six. Three findings remained and two appeared in `replay/transport.h`, a QNX conditional at line 2 and a Neutrino include at line 22.

## Decide what to test

| Priority | Evidence | Next check |
| --- | --- | --- |
| Review | An unguarded platform call, Linux header, native CPU flag, hardcoded compiler or host path | Inspect the preprocessed source or verbose compiler line. Confirm the selected backend, target architecture and sysroot. |
| Verify | A guarded platform call, configure-time execution, dependency, board header or legacy QNX conditional | Check the active branch and package resolution. Exercise a small client with the intended SDK and board or guest. |
| Info | A known QNX header or target check | Confirm this code is included in the intended build. |

For example, `epoll_wait()` may be behind a guard or supplied by a compatibility layer. Inspect the symbol and test timeout and wakeup behavior before changing that code. See [the directive review](compatibility.md) for the QNX macro references and supported hardware headers.

## What the report means

The [shared scanner](../web/audit.mjs) reads C/C++ sources and headers, plus the following selected literal declarations.

| File | Patterns |
| --- | --- |
| CMakeLists.txt, *.cmake | `find_package`, `pkg_check_modules`, `pkg_search_module`, `try_run`, compiler and Linux target settings, selected compile and link flags |
| Makefile, GNUmakefile, BSDmakefile, *.mk | Compiler and flag assignments, including simple `$(shell pkg-config …)` requests |
| meson.build | `dependency` with a simple version argument |
| conanfile.txt | Package references under `[requires]` |
| vcpkg.json | Top-level dependencies and `version>=` constraints |

Source checks mask comments, strings and macro bodies. Literal `#if 0` arms and alternatives after `#if 1` are omitted. Other source branches can appear together. Conditional means that a syntactic guard was seen, which can include a header guard. The scanner cannot resolve macros, aliases, build variables, transitive dependencies, package alternatives, link order or runtime paths. Unrecognized patterns can be missed. A matching identifier can belong to a local implementation.

- A single `--json` scan returns `qnx-hub.audit.v1`. `evidence` is `static` and `compatibility` remains `unknown`, including for zero findings. A successful scan exits 0. Invalid arguments or a fatal traversal error exit 2.
- A pair returns `{before, after, delta}`. Finding identity uses project-relative path, rule, label and guard status. Line numbers are one-based and can move. Repeated matches are condensed. A renamed file or a new guard can produce both an addition and a removal. A disappearance alone proves no fix.
- `delta.dependencies` compares declarations by path, package source and name. Exact constraints pair first. A single unmatched value on each side counts as a change. Ambiguous leftovers appear as additions and removals. A null version means no readable constraint. Resolved versions and target ABI remain unknown.
- `probes` samples up to five call sites per family per file and ten per family per project, prioritizing different files. `summary.probeFiles` and `summary.probeFilesByStep` count every scanned file with a detected match before sampling. `recipe` is a Hub workflow for the detected families, or null. A header alone adds no probe.

## Scope and privacy

No build script, compiler, package manager or project code runs during a scan. The browser reads selected files locally. Reports include relative paths, recognized names, line numbers and package requirements. Review these before sharing. Recipes contain no source paths or dependency names.

Each side accepts up to 500 files, 1 MiB per file, 8 MiB total and 1,024 characters per relative path. Hidden entries, unsupported files and common generated or vendored directories are outside scope. Exclusions include `build`, `cmake-build-*`, `CMakeFiles`, `out`, `dist`, `target`, `vendor`, `third_party`, `third-party` and `node_modules`. Select a specific excluded directory as the project root to inspect its contents.

Use the CLI on a stable local checkout. It rejects symlink roots, skips symlink entries, nonregular files, binary or invalid UTF-8 data, and subdirectories beyond 32 levels. It stops with an error above 20,000 directory entries. Candidate files are read in path order. Over-limit inputs appear in `skipped`. The browser asks for a smaller selection when input limits are exceeded. Reports cap findings at 1,000, dependency declarations at 500 and shared directive hints at 24 per file. Check `summary.skipped`, `summary.truncated` and `delta.incomplete` before interpreting changes. Missing coverage calls for a smaller, matching pair of subtrees.
