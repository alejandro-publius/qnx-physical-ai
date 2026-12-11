# Parcel Sentinel: simulation contract

Parcel Sentinel is a simulation and developer test kit for a parcel-transfer station. It never drives a motor or talks to physical equipment. Its output is an advisory classification; choosing to run or stop real equipment is explicitly outside this project.

## Observation protocol v1

CSV fields in order: tick,epoch,seq,kind,value. A file may begin with exactly that header. The integers are decimal; the first three fields must be positive. Tick is a unitless logical tick, not wall time. Value is a nonnegative simulated distance in millimeters for sample events and zero for gap/restart. The state machine starts at epoch 1 with no sequence and output HOLD.

- A legitimate restart advances the epoch by exactly one and invalidates the old sequence window. A restart is never clear.
- A sample must be newer than the previous accepted logical tick and its sequence must increase within the current era. Stale, duplicate, unknown, explicitly missing, and invalid observations are never accepted as clear. Invalid events clear readiness without advancing identity. A positive sequence gap advances the watermark but gives HOLD.
- An observed distance at or beyond exactly 300 mm is clear for the toy scenario. It is not a threshold for a real machine.
- Require two valid consecutive clear observations after startup or any HOLD before the next CONTINUE classification. Never synthesize backdated evidence.
- Replays must show HOLD on mid-stream fault; a fresh pair should recover. Test both so a permanently held implementation cannot pass.
- Native QNX uses messaging to keep the simulator and verdict model separate. The same rules on a host are useful for tests but do not prove a QNX guest ran.

## Evidence hierarchy

1. Local host assertions and a deterministic synthetic trace.
2. Native build receipt with SDK/toolchain, target and exact revision.
3. QNX 8.0 guest transcript naming architecture, same authored fixture, and verdict comparisons.
4. A short readable failing/fixed demo, plus independent verification. Never represent a browser simulation as level 2 or 3.

The closest functional benchmark is GUARD; Trimaran sets the evidence bar. The targeted outcome is a specific, reproducible QNX data-freshness workflow, not a copy or claim of enterprise robotics readiness. Do not add dependencies or generate extra source just to inflate LOC.
