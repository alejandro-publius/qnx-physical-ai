# Parcel Sentinel · QNX Physical AI

A simulation-first robotics developer tool. A parcel station’s simulated sensor stream goes stale; compare a simple distance-only rule with an advisory that remembers whether a sample is fresh, ordered, and from the active run. The work targets QNX 8.0; this preview does not control machinery.

## Try the preview

Open `demo/index.html` on your computer. Follow the healthy, stalled and recovered observations. The browser uses synthetic input and is not QNX runtime evidence.

On macOS or Linux with a C compiler and Python 3:

```sh
sh integration/host-evidence.sh
```

This builds the original C host adapter, runs fixed invariants and a 200-seed comparison, and records the source inventory. Results go to a temporary directory printed by the script. A host pass does not verify a QNX build or guest.

- [Observation contract](docs/contract.md)
- [Benchmarks and judging evidence](docs/benchmark.md)
- [Submission readiness](docs/proof-review.md)
- [QNX target setup](target/README.md)

## Verified so far

Our C host run matched the expected result in 20,587 synthetic observations across 200 seeds. It emitted no false CONTINUE or false HOLD classifications. The intentionally simple baseline emitted 6,400 false CONTINUE verdicts. See [host evidence](evidence/README.md) for denominators and why this is not QNX or real-world proof. The native-target source currently measures 630 comparable C lines versus 6,148 in the pinned GUARD source-path inventory.

## Replay and verify an episode

```sh
sh integration/phase-two.sh
```

This runs the [silence watchdog](deadline/README.md), the [episode evidence checker](episode/README.md), and the [independent host contract challenge](challenge/README.md). The watchdog can emit one HOLD even if the producer is completely silent and requires two fresh clear observations before recovery. The checker pins SHA-256 digests and identifies changed CSV records so a reviewer can reproduce a discrepancy. The [opt-in QNX relay](target-watchdog/README.md) now wires that watchdog to a native receive timeout. Six host tests verify its portable relay against a scripted clock; the QNX adapter has not yet been built or exercised in a guest. The separate contract challenge matched all 9,149 expected receipts in 1,153 test streams.

## Contest status

This is an implementation preview proposed on a review branch of a private repository, not a Devpost submission. QNX target execution, source-size parity with the pinned benchmark, final demo, and public licensing must be verified separately. The [submission rules](https://qnx.devpost.com/rules) and [deadline](https://qnx.devpost.com/details/dates) govern the entry. Keep SDK images, license material, and anything you cannot redistribute out of Git.

