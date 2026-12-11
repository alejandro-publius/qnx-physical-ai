#!/usr/bin/env python3
"""Run an independent, labeled differential campaign on non-actuating parcel traces."""
import argparse
import csv
import hashlib
import io
import json
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

from oracle import CONTINUE, HOLD, HEADER, Ledger, distance_only, parse
from scenarios import FAMILIES, build


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def model(rows):
    ledger = Ledger()
    return [ledger.classify(parse(row))[0] for row in rows]


def native(path, trace, raw):
    process = subprocess.run([str(Path(path).resolve())], input=trace, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, text=True, timeout=10)
    if process.returncode:
        raise RuntimeError("Candidate exited %d: %s" % (process.returncode, process.stderr.strip()[:260]))
    report = csv.DictReader(io.StringIO(process.stdout))
    if report.fieldnames != ["tick", "epoch", "seq", "verdict", "reason"]:
        raise ValueError("Candidate must emit tick,epoch,seq,verdict,reason CSV")
    records = list(report)
    if len(records) != len(raw):
        raise ValueError("Candidate emitted %d decisions for %d observations" % (len(records), len(raw)))
    decisions = []
    for i, (record, source) in enumerate(zip(records, raw)):
        event = parse(source)
        identity = tuple(str(n) for n in (event.tick,event.epoch,event.seq)) if event else ("0","0","0")
        if tuple(record[k] for k in ("tick","epoch","seq")) != identity:
            raise ValueError("Candidate row %d does not identify its input" % (i+1))
        if record.get(None) or record["verdict"] not in (CONTINUE,HOLD) or not record["reason"]:
            raise ValueError("Bad candidate receipt at row %d" % (i+1))
        decisions.append(record["verdict"])
    return decisions


class Metrics:
    def __init__(self):
        self.count = Counter()
        self.recovery = Counter()
        self.families = defaultdict(Counter)
        self.examples = []

    def add(self, seed, trace, actual):
        if len(trace.rows) != len(actual):
            raise ValueError("A verdict is required for every observation")
        for i, (expected, got) in enumerate(zip(trace.rows, actual)):
            pair = (expected.expected, got)
            outcome = {(HOLD,CONTINUE): "false_continue", (CONTINUE,HOLD): "false_hold",
                       (HOLD,HOLD): "correct_hold", (CONTINUE,CONTINUE): "correct_continue"}[pair]
            self.count[outcome] += 1
            self.families[expected.family][outcome] += 1
            if pair[0] != pair[1] and len(self.examples) < 4:
                self.examples.append({
                    "seed": seed, "data_row": i+1, "family": expected.family, "phase": expected.phase,
                    "expected": expected.expected, "actual": got, "row": expected.raw,
                })
        for episode in trace.episodes:
            after = actual[episode.release:episode.release+episode.length]
            first = next((index+1 for index,v in enumerate(after) if v == CONTINUE), None)
            label = "never_resumed" if first is None else (
                    "premature_first" if first == 1 else "correct_second" if first == 2 else "late")
            self.recovery[label] += 1

    def document(self):
        numbers = {k:self.count[k] for k in ("false_continue","false_hold","correct_continue","correct_hold")}
        h = numbers["false_continue"] + numbers["correct_hold"]
        c = numbers["false_hold"] + numbers["correct_continue"]
        return {
            **numbers, "observations": h+c, "required_hold": h, "permitted_continue": c,
            "false_continue_rate_among_required_holds": round(numbers["false_continue"]/h,6) if h else None,
            "false_hold_rate_among_permitted_continues": round(numbers["false_hold"]/c,6) if c else None,
            "recovery": {k:self.recovery[k] for k in ("premature_first","correct_second","late","never_resumed")},
            "by_family": {name:dict(sorted(v.items())) for name,v in sorted(self.families.items())},
            "first_mismatches": self.examples,
        }


def score(seeds=64, first_seed=0, blocks=len(FAMILIES), candidate=None, fixtures=None):
    if not 1 <= seeds <= 4096 or not 1 <= blocks <= 1024:
        raise ValueError("Use 1..4096 seeds and 1..1024 blocks per seed")
    engines = {"distance_only": Metrics(), "reference": Metrics()}
    if candidate is not None:
        engines["native_host"] = Metrics()
    corpus_sha = hashlib.sha256()
    for seed in range(first_seed, first_seed+seeds):
        trace = build(seed,blocks)
        text = trace.csv()
        # Length and seed delimit each distinct trace unambiguously; include its labels.
        ground_truth = "".join("C" if obs.expected == CONTINUE else "H" for obs in trace.rows)
        corpus_sha.update(f"{seed}:{len(text)}:".encode("ascii"))
        corpus_sha.update(text.encode("ascii"))
        corpus_sha.update(ground_truth.encode("ascii"))
        raw = [obs.raw for obs in trace.rows]
        engines["distance_only"].add(seed, trace, [distance_only(parse(row)) for row in raw])
        engines["reference"].add(seed, trace, model(raw))
        if candidate:
            engines["native_host"].add(seed, trace, native(candidate,text,raw))
    report = {
        "schema": "parcel-observation-campaign/v1",
        "scope": "Deterministic constructed synthetic observations, no hardware or robot commands. Host execution only.",
        "ground_truth": "Expected decisions specified by each seeded scenario block, independently of both evaluators.",
        "comparison": "Distance-only = this project's intentionally simple baseline, not a measured competitor.",
        "parameters": {"first_seed": first_seed, "seeds": seeds, "blocks_per_seed": blocks,
                       "family_count": len(FAMILIES), "threshold_mm": 300, "clear_witnesses_required": 2},
        "corpus_and_labels_sha256": corpus_sha.hexdigest(),
        "engines": {k:v.document() for k,v in engines.items()},
        "native_status": "executed_on_host" if candidate else "not_run",
        "target_status": "not_measured_by_this_campaign",
    }
    if candidate:
        report["host_executable_sha256"] = hashlib.sha256(Path(candidate).read_bytes()).hexdigest()
    if fixtures:
        runs = []
        paths = sorted(Path(fixtures).glob("*.csv"))
        if not paths:
            raise ValueError("Fixture directory has no CSV files")
        for path in paths:
            text = path.read_text(encoding="utf-8")
            lines = text.splitlines()
            if not lines or lines[0] != HEADER:
                raise ValueError("Bad fixture header: "+path.name)
            expected = model(lines[1:])
            got = native(candidate,text,lines[1:]) if candidate else None
            runs.append({"file":path.name, "sha256":digest(text), "observations":len(expected),
                         "reference_continues":expected.count(CONTINUE),
                         "host_reference_mismatches":sum(a!=b for a,b in zip(expected,got)) if got is not None else None})
        report["simulator_fixtures"] = runs
    return report


def green(report):
    for tag in ("reference","native_host"):
        scores = report["engines"].get(tag)
        if scores and (scores["false_hold"] or scores["false_continue"]):
            return False
    return not any(r["host_reference_mismatches"] for r in report.get("simulator_fixtures", []) if r["host_reference_mismatches"] is not None)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="Score the constructed corpus")
    run.add_argument("--first-seed", type=int, default=0)
    run.add_argument("--seeds", type=int, default=64)
    run.add_argument("--blocks", type=int, default=len(FAMILIES))
    run.add_argument("--native", type=Path, help="Compiled local stdin/stdout observation executable")
    run.add_argument("--sim-dir", type=Path, help="Additional named flow CSVs (compared to the reference)")
    run.add_argument("--json", type=Path, help="Write pretty JSON here (default: stdout)")
    export = sub.add_parser("export", help="Reproduce one scenario trace")
    export.add_argument("--seed", type=int, default=0)
    export.add_argument("--blocks", type=int, default=len(FAMILIES))
    export.add_argument("--out", type=Path)
    export.add_argument("--expected", type=Path, help="Write row,expected,family,phase CSV")
    args = p.parse_args(argv)
    if args.cmd == "export":
        if not 0 <= args.blocks <= 1024:
            p.error("Use 0..1024 blocks")
        trace = build(args.seed,args.blocks)
        if args.out:
            args.out.write_text(trace.csv(), encoding="utf-8")
        else:
            sys.stdout.write(trace.csv())
        if args.expected:
            with args.expected.open("w",newline="",encoding="utf-8") as f:
                w = csv.writer(f, lineterminator="\n")
                w.writerow(["data_row","expected","family","phase"])
                w.writerows((i+1,o.expected,o.family,o.phase) for i,o in enumerate(trace.rows))
        return 0
    report = score(args.seeds,args.first_seed,args.blocks,args.native,args.sim_dir)
    text = json.dumps(report, indent=2, sort_keys=True, allow_nan=False)+"\n"
    if args.json:
        args.json.write_text(text,encoding="utf-8")
    else:
        sys.stdout.write(text)
    return 0 if green(report) else 1


if __name__ == "__main__":
    raise SystemExit(main())
