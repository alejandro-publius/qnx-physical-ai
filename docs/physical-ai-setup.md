# Archived setup notes

This was the initial robotics idea. For the working developer tool, its current scope and recorded native results, start with [QNX Hub](../README.md).

# QNX Physical AI

A simulation-first QNX Global Hackathon project for robotics. Working baseline: replay a small simulated sensor stream through a native QNX process and show an explicit pause when its input goes stale. No physical actuators, cloud AI services, or robot hardware are needed for the first demo. This repository is private while the project is scoped.

## First target run

1. Request and activate a [free non-commercial QNX SDP 8.0 license](https://www.qnx.com/getqnx) in myQNX.
2. Install [QNX Software Center](https://www.qnx.com/download/) and the QNX SDP 8.0 tools. Use the [official macOS build workflow](https://qnx.software/en/blog/2026/how-to-use-macos-to-develop-for-qnx) on Apple Silicon or a supported Ubuntu host.
3. Boot an official [QNX 8.0 Quick Start Target Image for QEMU](https://qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/about.html). The official QEMU host path specifies Ubuntu 22.04 or 24.04. Validate the image and host before choosing a graphics stack.
4. Capture the guest version and a successful native build and run. A build on the Mac alone is not proof of a working guest.

## Before submission

- See the [official Devpost rules](https://qnx.devpost.com/rules) and [deadline](https://qnx.devpost.com/details/dates): December 15, 2026, 11 a.m. Pacific.
- Choose one category after the prototype is working. Publish an open-source license and reproducible version, toolchain, and target instructions. The repository must be public by submission.
- Record a public YouTube demo under three minutes showing the project functioning, with QNX evidence and any limitations obvious.
- Keep QNX installers, images, license material, and credentials out of Git. Use authorized media and authored test data.

**Status:** setup only; no working QNX run, prototype result, or hackathon submission claimed.
