"""Contract checks on the original, simulated distance workcell (no hardware)."""

import csv
import hashlib
import io
import itertools
from pathlib import Path
import subprocess
import sys
import unittest

from generate import COLUMNS, MAX_COUNT, SCENARIOS, events, write_stream

HERE = Path(__file__).resolve().parent


def render(mode="normal", n=24, seed=7):
    out = io.StringIO()
    write_stream(out, mode, n, seed)
    return out.getvalue()


class FixtureTests(unittest.TestCase):
    def test_every_checked_in_replay_matches_generator(self):
        for mode in SCENARIOS:
            with self.subTest(mode=mode):
                raw = (HERE / "fixtures" / (mode + ".csv")).read_bytes()
                self.assertEqual(raw, render(mode).encode("ascii"))
                self.assertNotIn(b"\r", raw)
                self.assertTrue(raw.endswith(b"\n"))
                sheet = list(csv.reader(io.StringIO(raw.decode("ascii"))))
                self.assertEqual(tuple(sheet[0]), COLUMNS)
                self.assertEqual(len(sheet), 25)
                self.assertTrue(all(len(row) == 5 for row in sheet))

    def test_all_arrivals_have_positive_strict_ticks_and_valid_payload(self):
        for mode, n in itertools.product(SCENARIOS, (4, 5, 24, 25, 101)):
            with self.subTest(mode=mode, n=n):
                rows = list(events(mode, n))
                self.assertEqual(len(rows), n)
                self.assertTrue(all(a.tick < b.tick for a, b in zip(rows, rows[1:])))
                self.assertTrue(all(min(r.tick, r.epoch, r.seq) >= 1 for r in rows))
                self.assertTrue(all(0 < r.value < 10_000 if r.kind == "sample"
                                    else r.kind in {"gap", "restart"} and r.value == 0
                                    for r in rows))

    def test_normal_pass_traverses_both_directions_through_boundary(self):
        rows = list(events("normal"))
        values = [r.value for r in rows]
        self.assertEqual(values[6:9], [301, 300, 299])
        self.assertEqual(values[16:19], [299, 300, 301])
        self.assertEqual(values[0], values[-1])
        for i, row in enumerate(rows, 1):
            self.assertEqual((row.tick, row.epoch, row.seq, row.kind), (i, 1, i, "sample"))

    def test_stale_event_replays_previous_distinct_sample_then_resumes(self):
        rows = list(events("stale"))
        self.assertEqual([(r.tick, r.seq, r.value) for r in rows[10:14]],
                         [(11, 11, 95), (12, 12, 90), (13, 11, 95), (14, 13, 90)])
        self.assertEqual(sum(a.seq >= b.seq for a, b in zip(rows, rows[1:])), 1)

    def test_gap_replaces_one_observation_not_the_sensor_epoch(self):
        base, altered = list(events("normal")), list(events("gap"))
        self.assertEqual([(r.tick, r.epoch, r.seq, r.kind, r.value) for r in altered if r.kind != "sample"],
                         [(13, 1, 13, "gap", 0)])
        self.assertEqual([a.tick for a, b in zip(base, altered) if a != b], [13])

    def test_restart_opens_new_epoch_then_samples_resume_at_two(self):
        rows = list(events("restart"))
        self.assertTrue(all(r.epoch == 1 for r in rows[:12]))
        self.assertTrue(all(r.epoch == 2 for r in rows[12:]))
        self.assertEqual(tuple(rows[12]), (13, 2, 1, "restart", 0))
        self.assertEqual([r.seq for r in rows[12:]], list(range(1, 13)))
        self.assertEqual((rows[13].kind, rows[13].value), ("sample", 90))

    def test_jitter_seed_is_reproducible_and_bounded(self):
        a, b, normal = list(events("jitter")), list(events("jitter", seed=91)), list(events("normal"))
        self.assertEqual(a, list(events("jitter", seed=7)))
        self.assertNotEqual(a, b)
        for rows in (a, b):
            self.assertEqual(rows[0].tick, 1)
            self.assertEqual({v.tick - u.tick for u, v in zip(rows, rows[1:])}, {1, 2})
            self.assertTrue(all(abs(u.value-v.value) <= 6 for u, v in zip(rows, normal)))
            self.assertTrue(all(u.seq == v.seq for u, v in zip(rows, normal)))

    def test_jitter_seed_does_not_affect_other_modes(self):
        for mode in ("normal", "stale", "gap", "restart"):
            self.assertEqual(render(mode, seed=-100), render(mode, seed=8453))

    def test_stale_replay_remains_valid_at_shortest_input(self):
        rows = list(events("stale", 4))
        self.assertEqual([r.seq for r in rows], [1, 2, 1, 3])

    def test_largest_trace_streams_and_repeats_physical_cycle(self):
        final = next(itertools.islice(events("normal", MAX_COUNT), MAX_COUNT - 1, None))
        self.assertEqual(final.tick, MAX_COUNT)
        self.assertEqual(final.seq, MAX_COUNT)
        self.assertEqual([r.value for r in events("normal", 48)][:24],
                         [r.value for r in events("normal", 48)][24:])

    def test_input_validation_no_accidental_empty_or_unbounded_trace(self):
        for mode, n in [("unknown", 24), ("stale", 3), ("jitter", MAX_COUNT + 1)]:
            with self.subTest(mode=mode, count=n), self.assertRaises(ValueError):
                next(events(mode, n))


class CliTests(unittest.TestCase):
    def run_cli(self, *args):
        return subprocess.run([sys.executable, "-B", str(HERE / "generate.py"), *args],
                              capture_output=True, check=False, timeout=5)

    def test_default_cli_is_only_csv_and_roundtrips_via_real_process(self):
        p = self.run_cli()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(p.stderr, b"")
        self.assertEqual(p.stdout, (HERE / "fixtures" / "normal.csv").read_bytes())

    def test_cli_replays_seed_in_distinct_processes(self):
        args = ["--scenario", "jitter", "--seed", "-572", "--count", "183"]
        a, b = self.run_cli(*args), self.run_cli(*args)
        self.assertEqual(a.returncode, 0, a.stderr)
        self.assertEqual(b.returncode, 0, b.stderr)
        self.assertEqual(hashlib.sha256(a.stdout).digest(), hashlib.sha256(b.stdout).digest())
        self.assertEqual(len(a.stdout.splitlines()), 184)

    def test_cli_invalid_arguments_have_no_csv_stdout(self):
        for args in [("--scenario", "bogus"), ("--count", "3"), ("--count", "100001"),
                     ("--count", "lots"), ("--seed", "NaN")]:
            with self.subTest(args=args):
                p = self.run_cli(*args)
                self.assertEqual(p.returncode, 2)
                self.assertEqual(p.stdout, b"")
                self.assertIn(b"error:", p.stderr)


if __name__ == "__main__":
    unittest.main()
