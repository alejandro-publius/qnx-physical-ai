"""Run using 'python3 -m unittest discover -s verify -p test_*.py -v'."""
import csv
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from campaign import Metrics, green, model, native, score
from oracle import CONTINUE as C, HOLD as H, HEADER, LIMIT, Ledger, distance_only, parse
from scenarios import FAMILIES, build

HERE = Path(__file__).resolve().parent


class Parsing(unittest.TestCase):
    def test_valid_extremes_and_crlf(self):
        row = "1,2147483647,7,sample,2147483647\r\n"
        self.assertEqual((parse(row).epoch,parse(row).value), (LIMIT,LIMIT))
        self.assertEqual(parse("1,1,1,sample,0").value, 0)
        self.assertEqual(parse("0000000001,001,001,sample,00300").value, 300)

    def test_reject_noncanonical_records(self):
        rows = ["", "1,1,1", "1,1,1,Sample,400", "1,1,1,gap,5", "1,1,1,restart,5",
                "1,1,1,sample,-1", "1,1,1,sample,300.0", "1,1,1,sample,3e2", "00000000001,1,1,sample,300", "1,1,1,sample,00000000300", "1,1,1,sample,",
                "0,1,1,sample,301", "1,0,1,sample,301", "1,1,0,sample,301", " 1,1,1,sample,300",
                "1,1,1,sample,2147483648", "2147483648,1,1,sample,300", "1,1,1,sample,NaN",
                "1,1,1,sample,\x00301", "9"*192, "١,1,1,sample,300"]
        for row in rows:
            with self.subTest(row=row):
                self.assertIsNone(parse(row))

    def test_blank_row_emits_hold_without_losing_following_row(self):
        data = HEADER+"\n1,1,1,sample,301\n2,1,2,sample,301\n\n3,1,3,sample,300\n4,1,4,sample,300\n"
        run = subprocess.run([sys.executable,str(HERE/"oracle.py")], input=data,text=True,capture_output=True,check=True)
        rows = list(csv.DictReader(io.StringIO(run.stdout)))
        self.assertEqual([r["verdict"] for r in rows],[H,C,H,H,C])
        self.assertEqual((rows[2]["tick"],rows[2]["reason"]),("0","malformed"))


class Decisions(unittest.TestCase):
    def test_threshold_both_sides_and_initial_state(self):
        rows = [f"{i},1,{i},sample,{v}" for i,v in enumerate([299,300,300,0,301,300],1)]
        self.assertEqual(model(rows),[H,H,C,H,H,C])

    def test_duplicate_or_invalid_identity_does_not_poison_watermark(self):
        rows = ["1,1,1,sample,300", "2,1,2,sample,310", "9000,2,100,sample,999",
                "3,1,2,sample,999", "3,1,3,sample,300", "4,1,4,sample,300"]
        self.assertEqual(model(rows), [H,C,H,H,H,C])

    def test_explicit_gap_consumes_but_skipped_seq_does_not_poison_progress(self):
        rows = ["8,1,1,sample,300", "9,1,2,sample,300", "11,1,3,gap,0",
                "12,1,4,sample,300", "13,1,5,sample,300", "14,1,9,sample,400",
                "15,1,8,sample,750", "16,1,10,sample,300", "17,1,11,sample,300"]
        self.assertEqual(model(rows),[H,C,H,H,C,H,H,H,C])

    def test_restart_anchor_and_replayed_old_epoch(self):
        rows = ["1,1,1,sample,600","2,1,2,sample,600","3,2,7,restart,0",
                "4,2,8,sample,301","5,1,3,sample,990","5,2,9,sample,300","6,2,10,sample,301"]
        self.assertEqual(model(rows),[H,C,H,H,H,H,C])

    def test_consecutive_is_reset_even_when_already_holding(self):
        rows = ["1,1,1,sample,300","2,1,2,sample,299","3,1,3,sample,300","junk",
                "4,1,4,sample,300","5,1,5,sample,300"]
        self.assertEqual(model(rows),[H,H,H,H,H,C])

    def test_reject_same_or_jump_restart_epochs(self):
        rows = ["1,1,1,sample,300","2,1,2,sample,300","3,1,1,restart,0","3,3,1,restart,0",
                "3,1,3,sample,300","4,1,4,sample,300"]
        self.assertEqual(model(rows),[H,C,H,H,H,C])

    def test_affine_tick_and_same_side_mm_do_not_change_decisions(self):
        rows = ["1,1,1,sample,300","2,1,2,sample,301","2,1,3,sample,410",
                "3,1,3,sample,299","4,1,4,sample,999","6,1,5,sample,300","20,2,1,restart,0"]
        changed = []
        for row in rows:
            ev = parse(row)
            mm = (800 if ev.value>=300 else 2) if ev.kind=="sample" else 0
            changed.append(f"{ev.tick*7+11},{ev.epoch},{ev.seq},{ev.kind},{mm}")
        self.assertEqual(model(rows),model(changed))

    def test_no_recovery_without_second_clear_witness(self):
        rows = []
        for i in range(1,65):
            value = 300 if i%2 else 299
            rows.append(f"{i},1,{i},sample,{value}")
        self.assertEqual(set(model(rows)),{H})


class Campaign(unittest.TestCase):
    def test_coverage_and_seed_replay(self):
        a = build(17,len(FAMILIES))
        self.assertEqual(a,build(17,len(FAMILIES)))
        self.assertNotEqual(a.csv(),build(18,len(FAMILIES)).csv())
        self.assertTrue(set(FAMILIES).issubset({r.family for r in a.rows}))
        self.assertEqual(len(a.episodes),len(FAMILIES))

    def test_known_answers_do_not_consult_candidate(self):
        for seed in (0,1,13,991):
            trace = build(seed,2*len(FAMILIES))
            self.assertEqual([r.expected for r in trace.rows],model([r.raw for r in trace.rows]))

    def test_silent_hold_mutant_fails_and_never_recovers(self):
        trace = build(11,len(FAMILIES))
        m = Metrics()
        m.add(11,trace,[H]*len(trace.rows))
        d = m.document()
        self.assertGreater(d["false_hold"],0)
        self.assertEqual(d["false_continue"],0)
        self.assertEqual(d["recovery"]["never_resumed"],len(trace.episodes))

    def test_permissive_mutant_fails_required_holds(self):
        trace = build(7,len(FAMILIES))
        m = Metrics()
        m.add(7,trace,[C]*len(trace.rows))
        d = m.document()
        self.assertEqual(d["false_continue_rate_among_required_holds"],1)
        self.assertEqual(d["recovery"]["premature_first"],len(trace.episodes))

    def test_baseline_is_given_explicit_gap_and_malformed_fail_closed(self):
        self.assertEqual(distance_only(parse("8,1,4,gap,0")),H)
        self.assertEqual(distance_only(parse("broken,row")),H)
        self.assertEqual(distance_only(parse("8,1,4,sample,300")),C)

    def test_report_is_reproducible_and_not_target_evidence(self):
        r = score(seeds=4,first_seed=7)
        self.assertEqual(r,score(seeds=4,first_seed=7))
        self.assertEqual(r["native_status"],"not_run")
        self.assertEqual(r["target_status"],"not_measured_by_this_campaign")
        self.assertTrue(green(r))
        a,b = r["engines"]["distance_only"],r["engines"]["reference"]
        self.assertEqual(a["observations"],b["required_hold"]+b["permitted_continue"])
        self.assertGreater(a["false_continue"],0)
        self.assertEqual(b["false_continue"]+b["false_hold"],0)
        self.assertGreater(b["recovery"]["correct_second"],0)

    def test_adapter_rejects_missing_receipt_or_no_headers(self):
        with self.assertRaises(ValueError):
            native("/usr/bin/true",HEADER+"\n1,1,1,sample,300\n",["1,1,1,sample,300"])

    def test_export_cli_writes_rows_and_expected(self):
        with tempfile.TemporaryDirectory() as folder:
            src, expected = Path(folder)/"one.csv",Path(folder)/"answers.csv"
            result = subprocess.run([sys.executable,str(HERE/"campaign.py"),"export","--seed","1",
                                    "--out",str(src),"--expected",str(expected)],
                                    capture_output=True,text=True)
            self.assertEqual(result.returncode,0,result.stderr)
            with expected.open(newline="") as stream:
                gold = list(csv.DictReader(stream))
            actual = model(src.read_text().splitlines()[1:])
            self.assertEqual([r["expected"] for r in gold],actual)

    def test_checked_in_sim_fixtures(self):
        fixtures = HERE.parent/"sim"/"fixtures"
        if not fixtures.is_dir():
            self.skipTest("Independent sim fixture package unavailable")
        r = score(seeds=1, fixtures=fixtures)
        self.assertTrue({"normal.csv","stale.csv","gap.csv","restart.csv","jitter.csv"}
                        .issubset({f["file"] for f in r["simulator_fixtures"]}))

    def test_host_native_when_built(self):
        binary = Path(os.environ.get("PARCEL_HOST",str(HERE.parent/"native"/"build"/"parcel-host")))
        if not binary.exists():
            self.skipTest("Build host first to run cross-implementation check")
        r = score(seeds=8,first_seed=78,candidate=binary)
        self.assertEqual(r["native_status"],"executed_on_host")
        self.assertTrue(green(r))


if __name__ == "__main__":
    unittest.main()
