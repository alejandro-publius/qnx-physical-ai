"""Deterministic, output-only simulator for a tabletop parcel distance sensor."""

import argparse
import csv
from collections import deque
from typing import Iterator, NamedTuple, TextIO
import sys


COLUMNS = ("tick", "epoch", "seq", "kind", "value")
SCENARIOS = ("normal", "stale", "gap", "restart", "jitter")
# One physical story: empty shelf -> a parcel arrives and settles -> it leaves.
# Distances are synthetic engineering fixtures in mm, not hardware measurements.
PASS_MM = (900, 900, 800, 650, 500, 360, 301, 300, 299, 160, 95, 90,
           90, 90, 95, 160, 299, 300, 301, 360, 500, 650, 800, 900)
MIN_COUNT = 4
MAX_COUNT = 100_000


class Event(NamedTuple):
    tick: int
    epoch: int
    seq: int
    kind: str
    value: int


class RepeatableNoise:
    """Small portable PRNG for test jitter (not for security or randomness claims)."""

    def __init__(self, seed: int):
        self.state = seed % 2_147_483_646 + 1

    def choose(self, n: int) -> int:
        self.state = self.state * 48_271 % 2_147_483_647
        return self.state % n


def events(scenario: str, count: int = 24, seed: int = 7) -> Iterator[Event]:
    """Yield exactly count arrivals; seq measures producer order, tick arrival order."""
    if scenario not in SCENARIOS:
        raise ValueError("unknown scenario: " + scenario)
    if not MIN_COUNT <= count <= MAX_COUNT:
        raise ValueError(f"count must be {MIN_COUNT}..{MAX_COUNT}")
    rng = RepeatableNoise(seed)
    last_samples = deque(maxlen=2)
    tick, epoch, seq = 0, 1, 0
    inject_at = count // 2
    for index in range(count):
        tick += 1 + int(index > 0 and scenario == "jitter" and rng.choose(4) == 0)
        if index == inject_at and scenario == "stale":
            # Deliver a real older observation, not fabricated content with a new seq.
            past = last_samples[0]
            yield Event(tick, past.epoch, past.seq, "sample", past.value)
            continue
        if index == inject_at and scenario == "restart":
            # First event from the new producer epoch is its restart marker.
            epoch, seq = epoch + 1, 1
            last_samples.clear()
            yield Event(tick, epoch, seq, "restart", 0)
            continue
        seq += 1
        if index == inject_at and scenario == "gap":
            yield Event(tick, epoch, seq, "gap", 0)
            continue
        value = PASS_MM[index % len(PASS_MM)]
        if scenario == "jitter":
            value += rng.choose(13) - 6
        sample = Event(tick, epoch, seq, "sample", value)
        last_samples.append(sample)
        yield sample


def write_stream(out: TextIO, scenario: str, count: int, seed: int) -> None:
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(COLUMNS)
    writer.writerows(events(scenario, count, seed))


def bounded_count(raw: str) -> int:
    try:
        n = int(raw)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("count must be an integer") from exc
    if not MIN_COUNT <= n <= MAX_COUNT:
        raise argparse.ArgumentTypeError(f"count must be {MIN_COUNT}..{MAX_COUNT}")
    return n


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", choices=SCENARIOS, default="normal")
    parser.add_argument("--count", type=bounded_count, default=24,
                        help="arrivals to generate (4–100000; default 24)")
    parser.add_argument("--seed", type=int, default=7,
                        help="repeatable jitter pattern (default 7; ignored for other scenarios)")
    args = parser.parse_args()
    try:
        write_stream(sys.stdout, args.scenario, args.count, args.seed)
    except BrokenPipeError:
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
