"""Recalculate paired host timings against the complete, pinned host trial."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from math import isclose, isfinite
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent
PINS = {
    "measure.mjs": "ca5c9dbeee0c075cbf793cf52fec89d1e48d854b4f386d6ae1d566a7d6e3f42d",
    "trial.json": "85010818dc57920c370dd9f8d1cf0ef8480e2dbd175d4b63f98d6eb5cec657b7",
    "report.json": "b366e0697692dbcc5cb0e0cbcdb412882f62f0835b3997a47dc2186d7772ad04",
}
MODES = ["full", "selective"]
SEGMENTS = {"shared": slice(0, 2), "callers": slice(2, 6), "all": None}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def pinned(name):
    data = (HERE / name).read_bytes()
    require(sha256(data).hexdigest() == PINS[name], f"Bundled {name} changed")
    return data


def positive_ms(value):
    return type(value) in (float, int) and isfinite(value) and value > 0


def segment_stats(pairs, segment):
    # For each pair first sum that group's stages, then divide the two times.
    # The entire sequence uses the runner's outer timer, including loop overhead.
    def duration(run):
        if segment is None:
            return run["ms"]
        return sum(stage["ms"] for stage in run["stages"][segment])

    times = [(duration(p["full"]), duration(p["selective"])) for p in pairs]
    reductions = [1 - selected / full for full, selected in times]
    return {
        "fullMedianMs": median(full for full, _ in times),
        "selectiveMedianMs": median(selected for _, selected in times),
        "medianPairedReduction": median(reductions),
        "minPairedReduction": min(reductions),
        "maxPairedReduction": max(reductions),
        "pairsWithLessTime": sum(r > 0 for r in reductions),
    }


def check(report):
    pinned("measure.mjs")
    trial = json.loads(pinned("trial.json"))
    require(report["schema"] == "hub.local-paired-timing/1", "Unexpected report format")
    env = report["environment"]
    require(env["recipe"] == PINS["measure.mjs"], "Different measurement recipe")
    require(env["fixture"] == trial["basis"], "Different fixture")
    states = [trial["baseline"], *trial["reviews"]]
    require(report["source"] == [{"mask": s["mask"], "source": s["source"]} for s in states],
            "Different source sequence")

    raw = [[row for app in s["programs"] for row in app["rows"]] for s in states[1:]]
    require(len(raw) == 6 and all(len(stage) == 14 for stage in raw), "Incomplete trial")
    expected = sha256(json.dumps(raw, separators=(",", ":")).encode()).hexdigest()
    require(report["expected"] == expected, "Different reference observations")

    # Recompute selections independently from adjacent input hashes.
    all_ids = [app["id"] for app in states[0]["programs"]]
    selected = []
    for before, after in zip(states, states[1:]):
        prior = {app["id"]: app["inputs"] for app in before["programs"]}
        selected.append([app["id"] for app in after["programs"] if app["inputs"] != prior[app["id"]]])

    pairs = report["pairs"]
    require(len(pairs) == 8, "Expected eight measured pairs")
    for i, pair in enumerate([report["warmup"], *pairs]):
        label = f"Pair {i}" if i else "Warm-up"
        require(pair["order"] == (MODES[::-1] if i % 2 else MODES), f"{label} order changed")
        for mode in MODES:
            run = pair[mode]
            tag = f"{label} {mode}"
            require(run["digest"] == expected, f"{tag} observation digest differs")
            require(run["builds"] == (42 if mode == "full" else 18), f"{tag} build count differs")
            require(len(run["stages"]) == 6, f"{tag} needs six stages")
            for j, stage in enumerate(run["stages"]):
                ids = all_ids if mode == "full" else selected[j]
                require(stage["mask"] == states[j + 1]["mask"] and stage["selected"] == ids,
                        f"{tag} selection differs at edit {j + 1}")
                require(positive_ms(stage["ms"]), f"{tag} invalid duration at edit {j + 1}")
            total = sum(stage["ms"] for stage in run["stages"])
            require(positive_ms(run["ms"]) and total <= run["ms"] + 0.001, f"{tag} invalid total")
        ratio = 1 - pair["selective"]["ms"] / pair["full"]["ms"]
        require(isclose(pair["reduction"], ratio, rel_tol=1e-12, abs_tol=1e-12),
                f"{label} reduction differs")

    stats = {name: segment_stats(pairs, part) for name, part in SEGMENTS.items()}
    summary = dict(pairs=8, edits=6, programs=7, fullBuilds=42, selectiveBuilds=18,
                   observationsPerPair=84, comparedObservations=672)
    summary.update({k: v for k, v in stats["all"].items() if k != "pairsWithLessTime"})
    require(report["summary"] == summary, "Summary does not match raw times")
    return stats


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path, nargs="?", help="New timing JSON, or omit for bundled timings")
    parser.add_argument("--json", action="store_true", help="Print unrounded group statistics")
    args = parser.parse_args()
    try:
        data = args.report.read_bytes() if args.report else pinned("report.json")
        stats = check(json.loads(data))
    except (OSError, ValueError, TypeError, KeyError, OverflowError) as error:
        parser.exit(1, f"Check failed. {error}\n")
    if args.json:
        print(json.dumps(stats, indent=2))
        return
    print("PASS · 8 measured pairs · 84 matching observations per pair · warm-up excluded")
    print("Edit group              Full     Selective    Median paired time change")
    for name, label in [("shared", "Shared library"), ("callers", "Callers"), ("all", "All six edits")]:
        s = stats[name]
        delta = -s["medianPairedReduction"]
        change = f"{abs(delta):.2%} {'longer' if delta > 0 else 'less time'}" if delta else "unchanged"
        print(f"{label:18} {s['fullMedianMs']/1000:9.3f}s {s['selectiveMedianMs']/1000:11.3f}s    {change}")


if __name__ == "__main__":
    main()
