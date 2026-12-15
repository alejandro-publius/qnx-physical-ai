# Keep the error visible when an I²C service exits

You maintain the LCD 1602 example. The program did real work. During cleanup its I²C service disappeared. Should a script that starts this program see success?

## 1. Predict the result

Open `QNX-Hub-Review.html` and select **Seven samples** from the view menu next to **QNX Hub**. Leave **LCD 1602** selected to review recorded QNX 8 results offline.

- Original shows exit 0. A second thread finds the lock busy, so the test skips its read.
- PR #3 lets the test read 73 from the next service. None of the seven apps reports the failed close.
- Select **Both PRs**. The library returns −4. Select **L472** to see that the LCD sample still exits 0. In lcd-1602.c the call at line 66 drops that result.
- Select **Restore edits**, then **View diff**. One caller check makes the LCD sample exit 1. Remove each check in turn. Every smaller set loses reporting or the follow-up read. Select **Restore edits** again.

Here “smallest” means a unique minimum among the 64 combinations tested. A passing sample exits 0 with clean cleanup, exits 1 on this fault and allows the harness to read 73 in both cases. The harness preserves the sample’s return. It performs the read itself.

## 2. Get the patch and stage a clean checkout

Select **2 vCPU**, then **Download test kit**. Keep the page open. A second download replaces that request. Extract the ZIP to a new folder. Run these commands from the extracted folder in Bash with Node.js 22.14+ and Git. The kit has no npm dependencies. You can substitute a clean local clone of the same public repository if offline.

~~~sh
git clone https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples.git samples
git -C samples checkout --detach 4d3db29046f3a732508f976bcb94970326838aba
git -C samples apply --check ../change.patch
node recovery/challenge.mjs stage request.json samples change.patch run
git -C samples status --short
~~~

The final command prints nothing. The tool reads 11 pinned sources, checks the entire patch, applies it to a temporary copy and uses your checkout for the original and patched LCD builds. The other controls come from the pinned kit. Inspect run/checkout.json, run/src and change.patch. A changed file, unexpected checkout or mismatched request stops staging.

## 3. Boot a disposable QNX guest

Use your own installed QNX SDP 8. This recipe matches QNX OS 8.0.0 x86_64, kernel 2026/10/30-09:10:05EDT and qcc -Vgcc_ntox86_64 with GCC 12.2.0. The test uses a virtual /dev/hub-i2c-test service. No Pi, physical bus or network access is required for the boot.

**Linux.** The standalone launcher has been syntax-checked. The recorded runs use the same Linux image builder through the Mac launcher below. Use a disposable x86_64 Linux SDK machine with an empty writable /vm directory, $HOME/qnx800/qnxsdp-env.sh, the QEMU image packages for mkqnximage, Bash, sha256sum, file, Python 3 and qemu-system-x86_64. Run this once per disposable environment. The runner leaves the build under /vm for local inspection.

~~~sh
bash recovery/linux-guest.sh run
~~~

**Configured Mac-QNX installation.** The recorded demonstration uses the existing Mac-QNX host helper, its private SDK volume and the two prebuilt local runner images. Only on that configured installation, set MAC_QNX to the absolute Mac-QNX directory and use this command instead.

~~~sh
bash recovery/mac-guest.sh run
~~~

Both paths build locally, save run/build.json before boot, then start QEMU with two virtual CPUs and no network adapter. The 4 vCPU + load option adds one priority-12 FIFO worker in the guest. It pauses between bursts and has a time limit. This checks outcomes under one additional load condition. It does not measure worst-case latency. Keep the SDK, binaries, images and full startup log private.

## 4. Check a new return

On the same page, select **Open build.json** and choose `run/build.json`. Then select **Open console.log** and choose `run/console.log`. Or run a local comparison from the kit.

~~~sh
node recovery/challenge.mjs check run
~~~

Expect 88 matching observations from 44 unique clients, two scenarios each. LCD has 16 rows. Find these fault rows by their first number.

| Mask | Change | Cleanup | Exit | Harness |
| --- | --- | --- | --- | --- |
| 0 | Original | 0 | 0 | Lock busy |
| 32 | PR #3 | 0 | 0 | Read 73 |
| 33 | Both PRs | −4 | 0 | Read 73 |
| 35 | Plus LCD check | −4 | 1 | Read 73 |

Before accepting the real file, try recovery/focused.txt. The page rejects its old ID. To see what a single wrong column looks like, change the app return in a copy of the mask 35 row. The following command leaves the original intact.

~~~sh
node -e "const f=require('node:fs'),s=f.readFileSync('run/console.log','utf8'),v='35 37 1 APP 2 7794 9 -4 1'; if(!s.includes(v)) throw Error('LCD row missing'); f.writeFileSync('wrong.log',s.replace(v,v.slice(0,-1)+'0'),{flag:'wx'})"
node recovery/challenge.mjs check run wrong.log
~~~

The second command should fail and name the app return column. In the page you can try wrong.log before the correct log. Only a matching return consumes the request. Select **Save checked record** for a small shareable JSON containing the request, hashes and test block. Recheck an exported record using the kit.

~~~sh
node recovery/challenge.mjs receipt PATH_TO_RECORD.json
~~~

In **Seven samples**, scroll to **Verify a saved run** and select **Open checked record** to verify a teammate’s JSON without installing anything. A saved record is a replay. A per-tab token distinguishes the issued request from an old boot. Hashes catch mismatched inputs and builds. A person who can rewrite a whole report can manufacture a match. The result does not establish identity or prove independent adoption.

PR #3 is Mohit242-bit’s I²C recovery change. PR #13 is alejandro-publius’s cleanup status change. Hub combines the relevant changes locally and checks the callers. No merge is implied.

- https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3
- https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13
