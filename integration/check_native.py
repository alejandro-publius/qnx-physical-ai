#!/usr/bin/env python3
"""Compare original synthetic edge cases against a native runner."""
from __future__ import annotations
import argparse
import csv
import io
import json
from pathlib import Path
import subprocess
import sys

H = "HOLD"
C = "CONTINUE"
CASES = (
    ("startup_and_threshold", (
        (1,1,1,"sample",300,H), (2,1,2,"sample",300,C),
        (3,1,3,"sample",299,H), (4,1,4,"sample",301,H), (5,1,5,"sample",301,C))),
    ("transport_gap_breaks_clear_streak", (
        (1,1,1,"sample",500,H), (2,1,2,"sample",500,C),
        (3,1,3,"gap",0,H), (4,1,4,"sample",500,H), (5,1,5,"sample",500,C))),
    ("duplicate_cannot_clear", (
        (1,1,1,"sample",400,H), (2,1,1,"sample",400,H), (3,1,2,"sample",400,H),
        (4,1,3,"sample",400,C))),
    ("restart_rejects_old_epoch", (
        (1,1,1,"sample",500,H), (2,1,2,"sample",500,C), (3,2,1,"restart",0,H),
        (4,1,3,"sample",500,H), (5,2,2,"sample",500,H), (6,2,3,"sample",500,C))),
    ("stale_tick_rejected", (
        (10,1,1,"sample",400,H), (12,1,2,"sample",400,C),
        (11,1,3,"sample",400,H), (13,1,3,"sample",400,H), (14,1,4,"sample",400,C))),
    ("skipped_sequence_holds_then_recovers", (
        (1,1,1,"sample",400,H), (2,1,2,"sample",400,C),
        (3,1,4,"sample",400,H), (4,1,5,"sample",400,H), (5,1,6,"sample",400,C))),
    ("clear_streak_resets_after_every_bad_reading", (
        (1,1,1,"sample",301,H), (2,1,2,"sample",101,H),
        (3,1,3,"sample",301,H), (4,1,4,"sample",20,H),
        (5,1,5,"sample",301,H), (6,1,6,"sample",301,C))),
)
NATIVE_COLS = ("tick", "epoch", "seq", "verdict", "reason")


def run_case(exe: Path, events: tuple) -> tuple[list[str], str]:
    text = io.StringIO(newline="")
    writer = csv.writer(text, lineterminator="\n")
    writer.writerow(("tick", "epoch", "seq", "kind", "value"))
    writer.writerows(e[:5] for e in events)
    proc = subprocess.run([str(exe)], input=text.getvalue(), text=True, capture_output=True, timeout=8)
    if proc.returncode:
        return [], f"Native process exited {proc.returncode}: {proc.stderr.strip()}"
    rows = csv.reader(io.StringIO(proc.stdout))
    items = list(rows)
    if items and tuple(items[0]) == NATIVE_COLS:
        items.pop(0)
    if len(items) != len(events) or any(len(r) < 4 for r in items):
        return [], "Native runner did not emit one CSV verdict per observation"
    for item, event in zip(items, events):
        if tuple(item[:3]) != tuple(map(str, event[:3])):
            return [], "Native runner returned a verdict for the wrong observation ID"
    return [item[3] for item in items], ""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host-exe", type=Path, default=Path("native/build/parcel-host"))
    args = parser.parse_args()
    exe = args.host_exe.resolve()
    results = []
    for name, events in CASES:
        expected = [e[-1] for e in events]
        actual, error = run_case(exe, events)
        results.append({"scenario": name, "expected": expected, "actual": actual,
                        "passed": actual == expected and not error, "error": error})
    passed = sum(row["passed"] for row in results)
    print(json.dumps({"provenance": "host validation of authored synthetic traces; not a QNX guest run",
                      "passed": passed, "total": len(results), "cases": results}, indent=2))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, subprocess.TimeoutExpired) as exc:
        print(f"Could not run native host binary: {exc}", file=sys.stderr)
        raise SystemExit(2)
