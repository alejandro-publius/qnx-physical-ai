# Conveyor sorter

Open **Simulate → Conveyor** in the Hub or offline workbench. The line sorts eight parcels. Each label gives the parcel number and **intended** bin. For example, `3A` belongs in bin A. Bin counters show completed deliveries at the current instant. The setup panel and policy comparison summarize the entire run.

## Reproduce a routing error

1. Choose **Reset**, then **First issue · P3**. The gate sees parcel 3 at 4.000 s. Scan 4 arrived at 3.120 s, ahead of scan 3 at 3.920 s. Both messages reached the controller in time.
2. With **Arrival order (FIFO)**, the gate uses the first waiting scan. Parcel 3 goes to B. The next decision sends parcel 4 to A.
3. Switch to **Parcel ID** at the same instant. The gate now uses scan 3 and keeps scan 4 for its own parcel. All eight deliveries are correct.
4. Choose **Missed scan** for parcel 3. Without that message, matching by ID sends one parcel to Hold for review. Arrival order shifts the remaining assignments.

| Scenario                   | Policy        | Correct | Wrong bin | Held |
| -------------------------- | ------------- | ------: | --------: | ---: |
| No fault                   | Either        |       8 |         0 |    0 |
| Scan 3 delayed by 1,800 ms | Arrival order |       6 |         2 |    0 |
| Same delay                 | Parcel ID     |       8 |         0 |    0 |
| Scan 3 missing             | Arrival order |       2 |         5 |    1 |
| Same outage                | Parcel ID     |       7 |         0 |    1 |

Use **Play** or the timeline to follow individual parcels. The arrows step through distinct event times. Each comparison cell opens that parcel's gate decision under the chosen policy. A hold counts separately from a successful delivery.

## Compare a hold with a wrong delivery

Below the routing policies, the **Recorded host C study** shows results from a [saved run](../web/sorter-study.json). The browser reads the same summary in both the live Hub and the offline workbench. Changing the line setup affects the simulation above it. The recorded totals stay fixed.

Select **FIFO · 2 wrong** or **Parcel ID · 1 held** to load the same example at 4.000 s. An extra delay of 1,881 ms means scan 3 arrives at 4.001 s, one millisecond after the gate decision. Arrival order uses scan 4 for parcel 3, then the late scan for parcel 4. ID matching holds parcel 3 for review and routes parcel 4 correctly. Change **Match scans by** to switch policies at the same instant.

Across the study, ID matching avoided 1,480 wrong-bin deliveries and sent 361 additional parcels to review. The examples run in your browser. To check the recorded results with a fresh host build, follow the C instructions below.

## Timing assumptions

The [browser model](../web/line.mjs) uses integer milliseconds. The first parcel reaches the scanner at time zero. Destinations alternate A and B. Each scan normally takes 120 ms to reach the controller. A second, independent sensor supplies the physical ID when the parcel reaches the gate 2,000 ms after scanning. The gate sets the diverter. The parcel reaches it 300 ms later and enters its assigned bin after another 1,600 ms.

At a shared timestamp the model processes scans, message deliveries, gate decisions, diversions and exits in that order. Simultaneous deliveries keep scan order. At 1,000 ms spacing, adding exactly 1,000 ms to scan 3 ties it with scan 4. Adding 1,001 ms reverses the order. ID matching accepts a message at exactly its deadline, giving 1,880 ms of extra delay. One more millisecond triggers a hold and the late message is discarded. FIFO can reuse a late message for a later parcel if that message is still waiting.

The model assumes fixed speed, a reliable ID sensor and an actuator that follows every command. It covers one missing or delayed scan. No belt, driver, RTOS timing, scheduling, collisions or mechanical faults are measured. The two implementations share these assumptions. Agreement checks the routing logic only.

## Save or share an experiment

Choose **Export scenario** before leaving. **Import JSON** accepts up to 32 KiB and reruns both policies locally. You can also add the file to an Exchange pack. The file contains exactly six fields.

```json
{
  "schema": "qnx-hub/line-v1",
  "fault": "delay",
  "parcel": 3,
  "delayMs": 1800,
  "spacingMs": 1000,
  "policy": "fifo"
}
```

Use `none`, `delay` or `outage` for the fault and `fifo` or `tracked` for the selected policy. All numbers are integers. Parcel ranges from 1 to 8, extra delay from 0 to 4,000 ms and spacing from 800 to 1,600 ms. The delay setting applies only to a delayed scan.

## Check the browser model against C

From the repository root, run the [study](../scripts/sorter-study.mjs) with a host C11 compiler available as `cc`. The second command accepts an exported scenario. Both commands check both policies.

```sh
node scripts/sorter-study.mjs
node scripts/sorter-study.mjs --case conveyor-scenario.json
node --test tests/twin*.test.mjs tests/sorter-study.test.mjs
```

The [C controller](../runtime/sorter.c) computes all message arrival times up front. At each gate it searches the unused, eligible scans for the earliest arrival. The browser independently advances an event queue. The study compares **both the source scan ID and the route** for every decision. This catches the wrong scan even when it names the right bin.

The default study checks 845 scenarios at 800, 940, 1,000, 1,217 and 1,600 ms spacing. It covers all eight fault positions, missing scans, fault-free controls, delivery ties and deadline boundaries. Across 13,520 simulated decisions, the two implementations agree.

| Policy        | Correct | Wrong bin | Held |
| ------------- | ------: | --------: | ---: |
| Arrival order |   5,145 |     1,480 |  135 |
| Parcel ID     |   6,264 |         0 |  496 |

The scenarios emphasize timing boundaries. Their totals do not estimate field failure rates. ID matching needs an independent ID reading and a review path for missing scans.

### Replay on a separate machine

Generate the input vectors on the host. The following commands reproduce the split workflow locally.

```sh
node scripts/sorter-study.mjs --vectors > vectors.txt
cc -std=c11 -O2 -Wall -Wextra -Werror runtime/sorter.c -o sorter
./sorter < vectors.txt > routes.txt
node scripts/sorter-study.mjs --check routes.txt
```

For a QNX SDP 8 target, build `runtime/sorter.c` with the configured target C compiler, transfer the executable and `vectors.txt`, run the third command there, then check the returned `routes.txt` on the host. The controller uses standard C11 and needs no Node runtime. To replay one export, pass the same `--case` option to both Node commands.

Each LF-terminated input line gives mode (`N`, `D` or `O`), parcel, delay and spacing separated by single spaces. The controller echoes those fields followed by the FIFO and ID results in parcel order. Each two-character result gives the scan number and selected bin. `0H` means no eligible scan and a hold. A supplied trace is checked for exact agreement. Its origin and target architecture remain unverified.
