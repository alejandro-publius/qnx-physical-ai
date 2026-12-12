# Scheduling playground

Open [Playground](http://127.0.0.1:4173/#playground) in the local Hub or choose **Playground** in the offline demo. The browser computes both schedules from the same three jobs. All times are simulated milliseconds. You can work offline without a compiler, QNX image or board.

## Why does a high-priority thread miss its deadline?

Start with **Priority inversion**. The timeline opens at the first change in CPU order, 2 ms. Switch between **No inheritance** and **Priority inheritance** at that instant.

1. At 0 ms, Logger (priority 10) takes the mutex. It needs 4 ms of CPU work to release it.
2. At 1 ms, Video (priority 20) preempts Logger. Video needs 6 ms of CPU work and never touches the mutex.
3. At 2 ms, Control (priority 30) tries to take the same mutex and blocks. It needs 2 ms of work and must finish by 9 ms.
4. Without inheritance, Video keeps running until 7 ms. Logger can then finish its protected work and unlock at 10 ms. With inheritance, Logger borrows priority 30 while Control waits, runs ahead of Video and unlocks at 5 ms.

| Control metric | No inheritance | Priority inheritance |
| --- | ---: | ---: |
| Time blocked | 8 ms | 3 ms |
| Response time | 10 ms | 5 ms |
| Finish time | 12 ms | 7 ms |
| Deadline margin | 3 ms late | 2 ms spare |

QNX 8 uses priority inheritance by default for a mutex. The first run is a hypothetical comparison with that behavior removed. See the QNX 8 [pthread_mutex_lock() reference](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_mutex_lock.html) and [guide to detecting priority inversion](https://qnx.com/developers/docs/8.0/com.qnx.doc.ide.userguide/topic/detecting_priority_inversion.html).

**Try it.** Change Logger’s **Lock** from 4 to 1. Logger unlocks before Video arrives. The two CPU schedules now agree. Choose **Reset** to reload the current preset.

## What does a priority change cost?

Choose **Priority & preemption**. Sensor arrives at 2 ms while Encoder is running. Sensor starts at priority 15 and waits for Encoder at priority 25. In the second run, Sensor has priority 26. Its finish moves from 10 to 5 ms, inside its 6 ms deadline. Encoder’s finish moves from 7 to 10 ms and misses its 8 ms deadline.

Try reducing Encoder’s **CPU** from 7 to 5. In the second run, Sensor still finishes at 5 ms and Encoder finishes exactly on time. This model counts equality as meeting a deadline.

## Inspect and share

- Use **Play**, **Step**, the back arrow, or the timeline itself. The slider supports keyboard navigation. The selected interval shows the effective priority and state of every thread. The thin purple bar follows the mutex owner even when another thread is running. A dashed line marks a deadline within the plotted interval.
- The comparison buttons show the first thread’s finish and deadline margin. The table shows all three jobs. Response time equals finish minus release. It includes CPU work, ready time and time blocked on the mutex. Changing the deadline alone never changes the schedule.
- Choose **Export scenario** to download the inputs. **Import JSON** checks the file and recomputes both runs locally. You can also include the scenario in an **Exchange** pack. Save before leaving the tool to keep changes.

## JSON format

An exported scenario contains exactly these fields. The file limit in Playground is 8 KiB.

```json
{
  "schema": "qnx-hub/scheduler/v1",
  "experiment": "inversion",
  "tasks": [
    { "name": "Control", "priority": 30, "release": 2, "cpu": 2, "lock": 1, "deadline": 7 },
    { "name": "Video", "priority": 20, "release": 1, "cpu": 6, "lock": 0, "deadline": 13 },
    { "name": "Logger", "priority": 10, "release": 0, "cpu": 5, "lock": 4, "deadline": 15 }
  ]
}
```

Use exactly three tasks. Names are distinct ignoring case. Each name starts with an ASCII letter and has up to 12 ASCII letters, digits, underscores or hyphens. Numeric inputs are integers within the model’s limits.

| Field | Range | Meaning |
| --- | --- | --- |
| `priority` | 1–60 | Higher numbers run first |
| `release` | 0–20 | Earliest time the thread is ready, measured from 0 ms |
| `cpu` | 1–20 | Total CPU work in ms, including work inside the lock |
| `lock` | 0–`cpu` | Initial CPU work under the single shared mutex, or zero to skip it |
| `deadline` | 1–80 | Allowed response time in ms from release |

With `inversion`, the second run enables mutex priority inheritance. With `preemption`, both runs have inheritance. The second run gives the first task one priority level above the other two unless its original priority was already higher.

## Scope and reproducibility

The [simulator](../web/scheduler.mjs) dispatches the highest effective priority at each 1 ms boundary. Work pauses on preemption. Ties use FIFO order, with simultaneous releases in input order and preempted jobs retaining their queue positions. These choices illustrate QNX [priority scheduling](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.prog/topic/overview_PRIOR.html) and [FIFO scheduling](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.prog/topic/overview_FIFO_scheduling.html).

Lock attempts and handoffs cost no simulated time. At unlock the highest-priority waiter takes ownership, breaking ties by request order. An owner’s effective priority returns to its base level on unlock. Each thread has one job. The model omits CPU affinity, multiple processors, nested locks, interrupts, IPC, time slicing, context switch costs and timer jitter. It cannot predict target latency or prove schedulability. Measure the actual workload on the target.

Run `node --test tests/playground.test.mjs` to check both examples and the accounting invariants.

## How often does saving one deadline cost another?

Scroll to **Who misses a deadline?** in Playground. The [fixed study](../web/scheduler-study.json) stays separate from the editable timeline.

- Choose **Explore case 83**. At 3 ms Control blocks on Logger. Switch on priority inheritance. Control finishes at 9 ms instead of 18 ms and meets its 15 ms deadline. Video now finishes at 18 ms, five milliseconds late. Logger meets its deadline exactly in both runs.
- Choose **Explore case 199**. Promoting Sensor moves its finish from 16 to 6 ms, but Encoder goes from two milliseconds early to two late. Change Encoder’s **Due in** to 16 and inspect the second schedule again.

Both buttons open the first generated example in their respective experiment where the first job recovers its deadline, the second starts missing its own and the third still finishes on time. Export the inputs to share a case or choose **Reset** to return to the preset.

Run `node scripts/scheduler-study.mjs` for a reproducible JSON report. Seed `1364088840` generates 2,048 workloads per experiment. Each policy runs the same three jobs with the same deadlines, giving 6,144 deadlines per row. The [study](../scripts/scheduler-study.mjs) independently calculates the expected execution intervals and checks the simulator against them. All 8,192 schedules matched over 147,262 simulated milliseconds.

| Family and policy | First thread misses / 2,048 | All thread misses / 6,144 | Workloads with any miss / 2,048 |
| --- | ---: | ---: | ---: |
| Inversion without inheritance | 693 | 2,532 | 1,679 |
| Inversion with inheritance | 414 | 2,721 | 1,721 |
| Preemption at base priorities | 431 | 1,591 | 1,205 |
| Preemption with Sensor promoted | 143 | 1,541 | 1,198 |

Inheritance allowed **279 more Control jobs** to meet their deadlines. Video ran later and missed **468 additional deadlines**. Promoting Sensor recovered 288 Sensor deadlines at the cost of 238 Encoder deadlines. These examples illustrate why checking the highest-priority thread alone misses part of the scheduling tradeoff.

The generator varies CPU demand, release offsets and critical section lengths within two deliberate arrival orders. It draws each relative deadline independently from 1 to 30 ms. Some are shorter than the work required. These counts describe this synthetic sample and cannot estimate field failure rates.

### Independent timing check

The study derives the expected schedule from the durations using two closed-form cases.

- In the inversion family, Logger starts at zero. Video interrupts before unlock, then Control arrives before Video finishes. Without inheritance Logger unlocks at `Logger.lock + Video.cpu`. With inheritance it unlocks at `Control.release + Logger.lock − Video.release`. Control starts immediately at unlock. Video and Logger finish their remaining work in priority order.
- In the preemption family, Encoder starts at zero. Sensor arrives before Encoder finishes. Sensor starts at `Encoder.cpu` with the original priorities and at `Sensor.release` when promoted. Metrics runs after both finish.

The check compares the CPU assignment, mutex owner, effective priorities and thread states for every interval. It also checks start and finish times, response, time ready, mutex wait and deadline margin. These equations apply only to the generated arrival orders. Separate simulator tests cover ties, multiple waiters and idle time. Run `node --test tests/playground*.test.mjs tests/scheduler-study.test.mjs` to check both suites, including deliberate corruptions of the simulated results.
