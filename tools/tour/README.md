# Offline guided tour

Open [QNX-Hub-Guided-Tour.html](../../QNX-Hub-Guided-Tour.html) in a current browser with Web Crypto and gzip streaming support after extracting the source archive. The tour works offline. Only rebuilding or checking it requires developer tools.

## Rebuild from the source root

Use Node.js 24, npm, Git and a POSIX shell. Install the [portable builder dependencies](../portable/NOTICES.txt) once. This setup needs access to the npm registry or a populated local cache.

```sh
npm install --prefix tools/portable --no-save --no-audit --no-fund jsdom@24.1.0 esbuild@0.25.9 buffer@6.0.3 sha.js@2.4.12 crc-32@1.2.2
export NODE_PATH="$PWD/tools/portable/node_modules"
```

Build the offline files from the repository root. This regenerates the pulse replay and trace viewer first. It then refreshes the shared review kit in the challenge and the reviewer, bundles the marketplace and adds the tour.

```sh
npm run build:offline
```

The build replaces the generated HTML in the checkout. It also creates a split preview named `tools/portable/QNX-Hub.html`. That version needs `QNX-Hub-Review.html` beside it. The combined offline page and the guided tour each work as a single file.

## Verify the build

In the same shell, run the three portable checks and the tour rehearsal.

```sh
node tools/portable/check.cjs --single
node tools/portable/check.cjs
node tools/portable/review-check.cjs
node tools/tour/check.cjs tools/portable/QNX-Hub-Offline.html QNX-Hub-Guided-Tour.html
```

## Try the display repair

Open the tour HTML in a current browser. The 18 steps take about two minutes including loading time. **Pause** lets you advance with **Next**. **Play** resumes. **Exit tour** or Escape leaves the current screen open, and interacting directly with Hub hands control back to you. The last step offers **Replay**. Reduced motion starts the tour paused. Moving to another tab pauses a running tour.

The [project map](../../docs/project-map.md) shows a display and a light sensor sharing the same I²C library. The tour checks seven callers, switches to the corrected version, then uses Industrial automation to find a public proposal and isolate the change at line 66. A second edit to the temperature sensor shows what the saved Mac and QNX runs cover. The last stop leaves a maintainer looking at the proposed repair. All choices are reversible. No files are selected, downloaded or saved during playback.

The offline file stores the workspace and reviewer as separate compressed documents. Its loader checks the SHA-256 of the selected document before expanding it. The embedded app script retains its own content policy and hash.

Choose **Exit tour** at the end, then **Download repair kit**. Open a fresh copy of Hub and follow the [maintainer exercise](../../docs/repair-codelab.md) to check the kit. A decision in the offline app lasts until you reload the page. Start `node hub.mjs serve` to save releases in a checkout.

The builder checks the original bootstrap against its declared SHA-256 hash. The separate tour file includes one additional script and authorizes only its exact hash in the outer policy. Both embedded documents, their scripts, inner policies and notices remain intact. No server or separate script file is needed when viewing it.

The rehearsal compares the generated document with the original, verifies the hashes and checks both playback modes against the actual app. It accelerates the delays in jsdom and checks the controls, evidence and ordinary deep links. Run `node scripts/repair-browser.cjs` with Playwright 1.56.1, Chromium and WebKit installed to exchange two versions between the offline and server apps in separate browser contexts.
