# Reproduce an LCD failure

Open the offline Playground to run two C clients against the same simulated I²C failure. The original LCD sample is from QNX at revision 4d3db29046f3a732508f976bcb94970326838aba. The cleanup-only and deferred versions are partial fixes. The unchecked transfer and wrong character are deliberately introduced examples.

**Save replay** keeps just the selected client, write position and cleanup choice in a new copy of the offline viewer. Each opening executes both clients again. The file contains no returned observations from a teammate, local source edits or request identifiers. Use **Download test kit** when the recipient needs to rebuild the programs.

## Return an independent host build

Extract the entire downloaded Playground kit. Use Node.js 22.14+, Git and a C11 compiler named cc on macOS or Linux. Inspect the included files and run only code you trust. From the folder containing request.json and change.patch, run the following.

~~~sh
node playground/recheck.mjs
node playground/recheck.mjs --verify host-return.json
~~~

This applies the LCD portion of the exact patch in a temporary directory, validates the bundled library change, recompiles both clients and runs eight trials. Each gets a clean control, a write failure, a cleanup failure and both faults together. Reproducing the original failure is a successful comparison. Open host-return.json in **Playground → Open case or report**. A downloaded case JSON also works on its own for browser replay.

The host return contains the request, platform, hashes and measured counters. The browser executes only bundled WebAssembly, even when reading a return. It compares the returned values against freshly calculated results. A match cannot authenticate the operator. A return for another case is marked separately.

## Optional QNX guest

On a Mac already configured with the private QNX runner and MAC_QNX set, or a dedicated Linux QNX SDP 8 and QEMU environment as described in contribute/README.md, use new directories. Staging prepares both jobs without launching them.

~~~sh
node playground/recheck.mjs --stage staged
node playground/recheck.mjs --qnx run
node playground/recheck.mjs --verify run/qnx-return.json
~~~

The QNX option requests two boots with distinct identifiers, the same two-CPU profile, the selected write and matching control cases. The QNX guest runs C against a virtual resource manager. It must pass the existing driver, build, control and source checks before a combined return can be created. Keep the stage folders and logs private. The combined JSON is the portable record. This new two-boot command has been staged and tested with protocol checks. A fresh live boot of this command is still outstanding.

## What the browser executes

The eight clients, including the deliberately altered shift.c example for Compare, are precompiled from the supplied source files into freestanding WebAssembly with Clang. The C device adapter has no imported functions. It supplies SMBus calls, a minimal formatter for the sample's single padding format, and no-op delays. It resets the LCD backlight and any sticky error flags between runs. There is no QNX kernel, scheduling measurement or physical LCD in the browser.

Scan tests each of 7,794 write positions with both cleanup outcomes and two controls per client. The full reviewer also compares applicable measurements with QNX 8.0.0 x86_64 application recordings and separate virtual-device service records. A missing match stays visible.

The compiler version, inputs, client hashes and binary hashes are recorded in modules.json. With an identical Clang WebAssembly toolchain and wasm-ld on PATH, use WASM_CC to select clang, then run `node playground/build.mjs check`. Ordinary replay and local host builds require no WebAssembly compiler.

See lcd/sources/Apache-2.0.txt for the sample license and contribute/README.md for credits. The patch is relative to the pinned upstream tree. It changes the library and client. Nothing is applied to your working tree.
