#!/usr/bin/env python3
"""Independent reference for the synthetic, non-actuating parcel advisory.

The reference classifies observations from committed ledger identity and two
consecutive clearance witnesses. It does not call the native implementation.
"""
import argparse
import csv
import re
import sys
from dataclasses import dataclass
from typing import Optional, Tuple

HEADER = "tick,epoch,seq,kind,value"
HOLD = "HOLD"
CONTINUE = "CONTINUE"
LIMIT = 2147483647
THRESHOLD = 300
DECIMAL = re.compile(r"[0-9]+")


@dataclass(frozen=True)
class Event:
    tick: int
    epoch: int
    seq: int
    kind: str
    value: int


def parse(line: str) -> Optional[Event]:
    """ASCII, unquoted wire fields. No implicit epoch/sequence defaults."""
    wire = line[:-1] if line.endswith("\n") else line
    if not wire.isascii() or len(wire) > 191 or "\x00" in wire:
        return None
    fields = (wire[:-1] if wire.endswith("\r") else wire).split(",")
    if len(fields) != 5:
        return None
    tick, epoch, seq, kind, raw = fields
    if any(not DECIMAL.fullmatch(s) or len(s) > 10 for s in (tick, epoch, seq)):
        return None
    ids = tuple(int(s) for s in (tick, epoch, seq))
    if any(not 0 < n <= LIMIT for n in ids) or kind not in ("sample", "gap", "restart"):
        return None
    if not DECIMAL.fullmatch(raw) or len(raw) > 10:
        return None
    value = int(raw)
    if value > LIMIT or (kind != "sample" and value != 0):
        return None
    return Event(*ids, kind, value)


class Ledger:
    """Only the most recent committed identity and previous witness are needed."""
    def __init__(self) -> None:
        self.watermark: Tuple[int, int, int] = (0, 1, 0)
        self.prior_witness = False

    def classify(self, event: Optional[Event]) -> Tuple[str, str]:
        tick, epoch, seq = self.watermark
        consumes, witness = False, False
        if event is None:
            why = "malformed"
        elif event.tick <= tick:
            why = "stale_tick"
        elif event.kind == "restart":
            consumes = event.epoch == epoch + 1
            why = "restart" if consumes else "wrong_epoch"
        elif event.epoch != epoch:
            why = "wrong_epoch"
        elif event.seq <= seq:
            why = "stale_seq"
        else:
            consumes = True
            if event.seq != seq + 1:
                why = "seq_gap"
            elif event.kind == "gap":
                why = "gap"
            elif event.value < THRESHOLD:
                why = "near"
            else:
                witness = True
                why = "clear" if self.prior_witness else "recovering"
        if consumes:
            self.watermark = event.tick, event.epoch, event.seq
        verdict = CONTINUE if witness and self.prior_witness else HOLD
        self.prior_witness = witness
        return verdict, why


def distance_only(event: Optional[Event]) -> str:
    """Deliberately modest baseline: even explicit gaps/invalid rows fail closed."""
    return CONTINUE if event and event.kind == "sample" and event.value >= THRESHOLD else HOLD


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("trace", nargs="?", default="-", help="CSV path, or stdin (-)")
    args = p.parse_args(argv)
    stream = sys.stdin if args.trace == "-" else open(args.trace, encoding="utf-8", newline="")
    try:
        csvout = csv.writer(sys.stdout, lineterminator="\n")
        csvout.writerow(("tick","epoch","seq","verdict","reason"))
        state = Ledger()
        for i, line in enumerate(stream):
            if i == 0 and line.rstrip("\r\n") == HEADER:
                continue
            ev = parse(line)
            decision, why = state.classify(ev)
            csvout.writerow((ev.tick,ev.epoch,ev.seq,decision,why) if ev else (0,0,0,decision,why))
    finally:
        if stream is not sys.stdin:
            stream.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
