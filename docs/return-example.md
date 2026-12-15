# Check a host result for an LCD patch

All 7 programs pass on the host, but only 6 match the recorded QNX builds. Change one LCD condition and check why that program still needs a QNX run.

You need macOS or Linux, Node.js 22.14 or later, Git and a C11 compiler named `cc`. You can run this example offline without a board or QNX SDK.

## 1. Review the LCD patch

Open `QNX-Hub-Review.html#impact` from disk. Open the **Pull request #13** menu and select **View LCD patch**. The example includes both library fixes and 4 caller fixes. Selecting the patch leaves your repository unchanged.

Expand **Files changed**. The LCD condition changes from `if (smbus_cleanup(BUS))` to `if (smbus_cleanup(BUS) != I2C_SUCCESS)`. The expressions look equivalent, but the source files must match exactly. Under “Checks”, only **LCD 1602** has no matching QNX build.

## 2. Run the 7 programs on your host

Run this command from the repository root or the extracted test kit. To get the kit, open **Export** and select **Download test kit**. Use a new output directory for each run.

~~~sh
node scripts/return-example.mjs practice
~~~

The script builds only the bundled example. It tests a clean close and a failed close for each program with simulated I²C transfers. Expect **7/7 host programs passed** and **6/7 match recorded QNX inputs**.

## 3. Open the test result

With **LCD patch** selected, expand **Check a test result**. Select **Open test result** and choose `practice/result.json`. To review the patch from disk, select **Open Git patch** in the patch menu and choose `practice/change.patch` before opening the result.

The host result confirms that the LCD program passed locally. It still needs a QNX run. Select **Original** from the patch menu and open the same result again. Hub rejects it because the source files differ.

## 4. Verify the result in a terminal

~~~sh
node scripts/review-patch.mjs practice/change.patch --result practice/result.json
~~~

Expect exit code **1**. The host result is valid, but the review stays blocked because the LCD build has no matching QNX recording. Exit code **2** indicates an input or verification error. Hub can verify that the observations match the source and test harness. It can’t identify who ran the test.
