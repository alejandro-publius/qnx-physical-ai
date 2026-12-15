# Offline guided tour

Open [QNX-Hub-Guided-Tour.html](../../QNX-Hub-Guided-Tour.html) after extracting the source archive. The tour works offline. Only rebuilding or checking it requires developer tools.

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

## Explore the recording

Open the tour HTML in a current browser. Its 14 stops take about 77 seconds plus loading time. **Pause** lets you advance with **Next**. **Play** resumes. **Exit tour** or Escape leaves the current screen open, and interacting directly with Hub hands control back to you. The last step offers **Replay**. Reduced motion starts the tour paused. Moving to another tab pauses a running tour.

The tour follows the marketplace search, the Raspberry Pi project, the I²C patch review, a sensor change and the library comparison. It uses the app’s built-in QNX and Mac recordings. It never selects a file, downloads a kit, starts a guest or runs the C tests.

The builder checks the original bootstrap against its declared SHA-256 hash. The separate tour file includes one additional script and authorizes only its exact hash in the outer policy. Both embedded documents, their scripts, inner policies and notices remain intact. No server or separate script file is needed when viewing it.

The rehearsal compares the generated document with the original, verifies the hashes and checks both playback modes against the actual app. It accelerates delays and follows the same-file links by reopening the local document, since jsdom does not load new pages or execute module scripts automatically. It checks DOM behavior and evidence, without testing browser layout or CSP enforcement.
