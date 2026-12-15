# Share a tested workflow

For a short terminal exercise, run `node scripts/community-roundtrip.mjs --walk` from the source root with Node.js 22.14+ and a C11 compiler on macOS or Linux. It uses the Event pipe example in three temporary copies. [View the terminal recording](event-pipe.cast) in an asciicast v2 player. The recording uses scripted responses to the same prompts. Each host run tests the selected probes. All temporary copies are discarded on completion.

## Submit a change in the local app

Try both sides of a **POSIX baseline** review on one computer. A contributor increases the sample count and hands the maintainer a JSON file. The maintainer checks the change and reruns the four probes before saving the release locally.

Use macOS or Linux with Node.js 22.14+, Bash and a C11 compiler named `cc`. No QNX SDK or board is required. Extract the same source ZIP into two separate folders, one for each role.

## Propose the change

In the contributor’s folder, open a terminal beside `hub.mjs` and run the local app.

~~~sh
node hub.mjs serve
~~~

Open the address it prints. Leave the server running.

1. Select **Explore projects**. Search for `posix-baseline`, open **POSIX baseline** v1.0.0 and select **Fork**.
2. In **Workflow builder**, change **Samples per probe** from `500` to `600`. Select **Propose changes**. Check that the dialog shows v1.0.0 → v1.0.1.
3. Enter your handle under **Contributor name**. For **Change summary**, try “Collect 100 more timings per probe for a larger baseline.”
4. In that dialog, select **Run on host**. Look for **Checks passed**, **Host** and four results. Choose **Download proposal**.

The JSON includes the contributor name, summary, both workflow versions and the host report. Review it before sharing. For this exercise, leave the file on your computer.

## Review the proposal

In a second terminal, open the maintainer’s folder beside its own `hub.mjs` and run the app on a different port.

~~~sh
node hub.mjs serve 4174
~~~

1. Open the second address. Select **Changes → Open proposal** and choose the JSON you just downloaded.
2. Check the change from 500 to 600 samples and the four passing host results. Select **Accept changes locally**. Hub runs the probes again and saves v1.0.1 in the maintainer’s folder if they pass.
3. On v1.0.1, expand **Checks by target → View 2 reports**. Look for **Contributor** and **Maintainer**. Both reports should list the same bundle digest. Timings can differ.

The two recorded QNX 8 x86_64 runs in QEMU cover **v1.0.0**. The new release has host results only. A QNX result needs its own run for v1.0.1. If the proposal is out of date, fork the latest release and test again.

Press **Ctrl+C** in each terminal to stop the servers.

## Try a handoff without a browser

From the folder containing `hub.mjs`, run a separate example with three temporary copies.

~~~sh
node scripts/community-roundtrip.mjs
~~~

Expect `PASS event-pipe 1.0.0 → 1.1.0`, `host checks passed` and `stale proposal rejected`. The script leaves your registry unchanged.
