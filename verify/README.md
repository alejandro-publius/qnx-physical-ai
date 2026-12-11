# What would a distance-only observer miss?

This package checks a **software advisory for replayed parcel observations**. Nothing here commands a machine. The comparison is against a baseline we wrote, not against a competitor or a real-world safety system.

## A six-row counterexample

Run from the repository root after building the host executable:

```sh
make -C native native-host
native/build/parcel-host < verify/counterexample.csv
python3 verify/oracle.py verify/counterexample.csv
```

| Input | Distance-only | Required | Why |
| --- | --- | --- | --- |
| Tick 1, epoch 1, observation 1, 300 mm | CONTINUE | HOLD | One fresh clearance witness is not enough. |
| Tick 2, observation 2, 301 mm | CONTINUE | CONTINUE | Two consecutive fresh clear observations. |
| Tick 3, observation **2 again**, 999 mm | CONTINUE | **HOLD** | A large number from a replayed observation is not new clearance. |
| Tick 3, observation 3, 300 mm | CONTINUE | **HOLD** | The earlier rejected row did not consume tick 3. This is fresh witness one. |
| Tick 7, observation 4, 300 mm | CONTINUE | CONTINUE | Witness two; elapsed logical ticks alone neither clear nor invalidate it. |
| Tick 8, observation 5, 299 mm | HOLD | HOLD | Inside the 300 mm boundary. |

## Reproduce the measured comparison

Python 3.8+ standard library; native build needs a host C compiler. Commands use explicit paths and no network.

```sh
make -C native native-host
python3 -m unittest discover -s verify -p 'test_*.py' -v
python3 verify/campaign.py run --native native/build/parcel-host \
  --seeds 200 --sim-dir sim/fixtures --json /tmp/parcel-evidence.json
```

The single checked-in scorecard is [the host campaign report](../evidence/campaign.json); [reading the evidence](../evidence/README.md) gives the exact denominators and recovery windows. Compare its corpus-and-label digest to your regenerated file. The host executable digest may change with the compiler or machine. Counts are deterministic observations, not timings.

Distance-only rejects malformed rows and explicit gap/restart markers; it is **not** an intentionally always-continue baseline. It still treats a stale but distant sample as clear and cannot distinguish recovery witness one from two. Always-HOLD, by contrast, never makes a false CONTINUE but fails every eligible resumption. Tests give both failure directions weight.

## Why this is an independent check

1. `scenarios.py` constructs each trace from named blocks. Each line is assigned its expected decision **as the scenario is authored**; this code neither imports the ledger nor queries the C implementation. Every seed exercises 21 block families once at the default block count, including a quiet control. A fixed bootstrap restart makes the old-epoch test well formed. Adjacent block order, time spacing, distances, and recovery lengths vary by seed.
2. `oracle.py` independently evaluates raw input. Only accepted identities alter the epoch, sequence, and time watermark. The current and preceding observations must both independently support clearance. Rejects immediately interrupt the evidence sequence. Integer input fields use at most 10 ASCII digits; all values fit signed 32-bit range; IDs are positive; distance and markers may be zero.
3. `campaign.py` runs the actual compiled C host executable on each trace in a **new process** and checks it emitted an ordered receipt for every input line. Both reference and native are scored against the authored labels. A nonzero exit indicates disagreement or a malformed candidate response. Additional simulator fixtures are compared host-to-reference and are not double-counted in the main corpus.
4. `test_verification.py` includes threshold, invalid-identity, epoch, malformed-row, CLI, seed replay, and metamorphic checks. It deliberately tests fail-always-open and fail-always-closed alternatives to ensure neither can earn a pass.

To reproduce an individual failure listed in `first_mismatches`:

```sh
python3 verify/campaign.py export --seed 7 --out /tmp/parcel-7.csv \
  --expected /tmp/parcel-7.expected.csv
native/build/parcel-host < /tmp/parcel-7.csv
```

Rows in the report use **1-based data row numbers, excluding the header**. Recovery is counted from the first clear sample after a block releases a hazard. Categories are mutually exclusive: early on the first, correct on the second, late thereafter, or never inside the known-clear interval. The fault itself is scored separately as a row. The campaigns are balanced toward faults by design; the percentages are not field failure rates.

Schema: `parcel-observation-campaign/v1`. Top-level `parameters`, `corpus_and_labels_sha256`, `engines`, `native_status`, and `target_status` are always present. Per-engine fields include counts, denominators, rates, recovery categories, per-family counts, and counterexamples. Without `--native`, the CLI explicitly reports `not_run` and does **not** invent a host result. This campaign did not execute a QNX guest, time IPC, or observe hardware, so none of those conclusions follows from a green file.
