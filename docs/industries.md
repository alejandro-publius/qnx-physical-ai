# Find QNX software for your industry

Start [QNX Hub](../README.md#run-the-marketplace) and choose a field under **Browse by industry**. The links in the first column open the local server on its default port. You can also open [the offline app](../QNX-Hub-Guided-Tour.html) from the extracted ZIP, exit the tour and choose the same field.

The directory follows the eight industries in [QNX’s navigation](https://qnx.software/en/header.plain.html). A component can appear in several fields. We group it by what an engineer might use it for. The questions are examples. Each linked report names the software that actually had the problem.

![The QNX Hub industry directory lists eight industries and links to issues, pull requests, technologies and tutorials.](industry-directory.png)

## Pick a starting point

Choose an industry and follow its **open issues** count to see unresolved reports. **Related reports** also includes closed issues and proposed changes. Search in either order. `Rail open issues` and `open issues in rail` find the same reports. Once you pick an industry, type `open issues` in Marketplace to stay in that field. Try `workflows for robotics` or `QNX projects for medical devices` with **Ctrl+K** to switch fields.

With a keyboard, use **Skip to industries** on the home page and **Skip to results** on the next page. In the Marketplace search field, press **Enter** to focus the first match. Press **Enter** again to open it.

| Industry | Question to try | Example source | Related upstream discussion |
|---|---|---|---|
| [Automotive](http://127.0.0.1:4173/#industry/automotive) | Can a delayed dashboard update replace a newer one? | [Eclipse S-CORE channels](http://127.0.0.1:4173/#reference/score-base) | [C++ runtime conflict in an inference port](https://github.com/qnx-ports/build-files/issues/361) |
| [Commercial vehicles](http://127.0.0.1:4173/#industry/commercial-vehicles) | Will a retry give a fleet logger two copies of an event? | [Vanguard Telematics](http://127.0.0.1:4173/#reference/fleet) | [One failed read ends a sample](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/issues/7) |
| [Defense](http://127.0.0.1:4173/#industry/defense) | Which library revision can an offline reviewer check? | [QNX Ports build files](http://127.0.0.1:4173/#reference/build-files) | [A library hangs during startup](https://github.com/qnx-ports/build-files/issues/344) |
| [Heavy machinery](http://127.0.0.1:4173/#industry/heavy-machinery) | Can an operator panel report a failed disconnect? | [Display and sensor samples](http://127.0.0.1:4173/#reference/rig) | [Return the cleanup error](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) |
| [Industrial automation](http://127.0.0.1:4173/#industry/industrial-automation) | Can a display reconnect and still hide an error? | [QNX’s display program](http://127.0.0.1:4173/#project/raspberry-pi) | [Release the lock after service loss](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) |
| [Medical devices](http://127.0.0.1:4173/#industry/medical-devices) | Can a monitor withhold readings from the wrong source? | [Praxis rehabilitation prototype](http://127.0.0.1:4173/#reference/praxis) | [Check the sensor checksum](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/4) |
| [Rail systems](http://127.0.0.1:4173/#industry/rail-systems) | Was the platform number correct throughout the replay? | [Qt media events](http://127.0.0.1:4173/#reference/qt-media) | [Discard a stale device handle](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) |
| [Robotics](http://127.0.0.1:4173/#industry/robotics) | Can a retry repeat a command after its reply goes missing? | [ROS 2 graph discovery](http://127.0.0.1:4173/#reference/ros-graph) | [A distance sample waits indefinitely](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/issues/8) |

These are development exercises. A listing implies no deployment, endorsement, safety assessment or certification. The monitor, sign and robot examples use synthetic data.

Two projects open directly in the [floating map](project-map.md). In **Medical devices**, try the [Phila alarm comparison](http://127.0.0.1:4173/#reproduce/phila) using simulated oxygen readings and a host C test. In **Industrial automation** or **Heavy machinery**, follow [the display and light sensor](http://127.0.0.1:4173/#reproduce/display) through a recorded QNX 8 service failure. From any field, **QNX packages** compares the versions listed for your CPU.

## Narrow the results

- **Issues & PRs** lists public discussions from QNX’s samples and ports. Filter by open issues, closed issues or pull requests. Each result carries a snapshot date. Open the source link to check current status or add context upstream.
- **Problem** narrows a field to service loss, stale data, missing data, timing, repeated requests, regressions or target verification. The address bar keeps the filters. Try [open issues for robotics](http://127.0.0.1:4173/#industry/robotics?type=Issues&report=open).
- **Target** filters Hub tests and workflows. Use **All targets** to see outside projects and guides. A tutorial mentioning a Pi or a source file mentioning a QNX API cannot establish a hardware result.
- **Technologies and tutorials** separates the [QNX codelab collection](https://qnx.github.io/codelabs/) from product documentation. Look up a topic, author, platform or tool. Product links cover OS and virtualization, middleware, audio, cloud enablement, safety certification, physical AI and platforms.

## Go from a source line to a test

Search for `ros2graphd.cpp`. The graph daemon opens shared memory on [line 207](https://github.com/Marc-Dvci/rmw_qnx/blob/d2fccc0c44ea92175ee7a70bbf79e98393799330/rmw_qnx/src/ros2graphd.cpp#L207) and replies to messages on [line 416](https://github.com/Marc-Dvci/rmw_qnx/blob/d2fccc0c44ea92175ee7a70bbf79e98393799330/rmw_qnx/src/ros2graphd.cpp#L416). A test of messages alone misses the shared memory operation.

![The ROS 2 example links both calls, identifies the missing check and offers QNX probe times or a comparison with your own file.](ros-probes.png)

1. Choose **See QNX probe times**. Switch between the two operations. Select a bar to find one of ten recorded runs across two QNX 8 boots.
2. To try **Compare my copy**, save the following as `calls.cpp` and choose it. These two lines are input to the matcher. You do not need to compile them.

~~~cpp
ClockCycles();
MsgReply();
~~~

3. The file differs from the original. Hub still detects messages, adds clock checks and no longer detects shared memory. Choose **Use limit in workflow** to turn that selection into a draft for your own target.

The matcher reads the selected file locally. A changed hash means different bytes even if the selected tests stay the same. The matcher can miss calls hidden by macros or wrappers. The times measure small Hub programs, never the external application. [Review the 19 source files and checks](../tools/probe-matrix/SOURCES.md).

## How the directory is maintained

[Project listings](../web/projects.json) use full commit IDs. [Issues and industry mappings](../web/directory.mjs) and [guide metadata](../web/qnx-resources.mjs) were reviewed on December 15, 2026. Upstream pages can change after that date. Only source metadata and the links are included for external projects. The [sample attribution](../twins/bench/i2c/checkout/NOTICE.md) covers the code distributed with Hub.

To add a public repository, use **Marketplace** → **Contribute** → **List a project**. [Check and share a listing](../CONTRIBUTING.md#list-a-project).
