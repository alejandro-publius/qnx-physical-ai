# Replaying one parcel pass

A synthetic tabletop distance feed: empty shelf, arriving parcel, settled parcel, empty shelf again. Every file has the same 24 arrival slots so it is easy to explain exactly what a fault changed. This is a **host simulation**, not recorded sensor data, a QNX timing measurement, or an actuator.

From the repository root (Python 3, standard library only):

```sh
python3 sim/generate.py --scenario normal
python3 sim/generate.py --scenario jitter --seed 91 --count 96
python3 -B -m unittest discover -s sim -p 'test_*.py'
```

The generator emits CSV to stdout only: `tick,epoch,seq,kind,value`. Tick is a synthetic arrival clock, **not a measurement in ms**; sequence is the observation's producer order within its epoch. Distances are millimetres for `sample`; `gap` and `restart` carry zero. All tick, epoch and sequence fields are positive. It accepts 4–100000 arrivals, keeping only two previous observations in memory. No socket, account, device, clock or package installation is needed.

| Fixture | What to watch on the default 24-arrival stream |
| --- | --- |
| [normal](fixtures/normal.csv) | At ticks 7–9 a parcel approaches through 301, 300, 299 mm. At ticks 17–19 it departs through 299, 300, 301. The rule treats 300 as clear, not near; two new clear samples are needed to resume. |
| [stale](fixtures/stale.csv) | At tick 13 the reader sees epoch 1, seq 11 again, with its original 95 mm after seq 12. The next fresh sample has seq 13. |
| [gap](fixtures/gap.csv) | At tick 13 a declared loss of observation occupies seq 13. A gap says “unknown,” not “0 mm.” |
| [restart](fixtures/restart.csv) | At tick 13 the sensor announces epoch 2, seq 1. Its next observation is seq 2; no old-epoch observation is silently reissued. |
| [jitter](fixtures/jitter.csv) | Small bounded read noise (±6 mm) and occasional two-tick intervals. The exact numeric trace is repeatable from a seed; this is not a real-time performance benchmark. |

At other stream lengths, stale/gap/restart affect the arrival at zero-based index `count // 2`. The physical distance profile cycles every 24 arrivals; a seed only affects jitter. The checked-in CSVs are generated with `--count 24 --seed 7` and are compared byte-for-byte in the tests. Use the verifier's separate trace campaigns to stress malformed packets, skipped sequences, old epochs and other protocol edge cases; these five fixtures remain small enough to inspect by eye.
