"""Temporary owned data only; QNX-shaped packets are fabricated validator tests."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from artifacts import MAX_CSV_BYTES, MAX_MANIFEST_BYTES, MAX_ROWS, posix_cksum
from episode import ROW_CHANGE_PREVIEW, canonical_json, content_id


CLI = Path(__file__).with_name("episode.py")
BASE = {
    "fixture": b"tick,epoch,seq,kind,value\n1,1,1,sample,481\n2,1,2,sample,480\n3,1,3,gap,0\n4,1,4,sample,450\n",
    "verdicts": b"tick,epoch,seq,verdict,reason\n1,1,1,HOLD,recovering\n2,1,2,CONTINUE,clear\n3,1,3,HOLD,gap\n4,1,4,HOLD,recovering\n",
    "expected": b"tick,epoch,seq,verdict\n1,1,1,HOLD\n2,1,2,CONTINUE\n3,1,3,HOLD\n4,1,4,HOLD\n",
}


def _test_only_qnx_packet():
    packet = {
        **BASE,
        "status": b"PASS\n",
        "comparison": b"4 observations matched (3 HOLD, 1 CONTINUE)\n",
        "timings": b"record,roundtrip_ns\n1,100\n2,105\n3,110\n4,115\n",
        "timing_summary": b"observed_count=4\nmin_ns=100\nmean_ns=108\nmax_ns=115\n",
        "server_stdout": b"",
        "server_stderr": b"parcel-replay-v1 ready\n",
    }
    fake_receipt = [
        "platform=QNX", "release=8.0.0", "machine=x86_64", "processor=x86_64",
        "source_revision_user_supplied=" + ("a" * 40), "started_utc=2000-01-02T03:00:05Z",
        "finished_utc=2000-01-02T03:00:06Z", "binary_cksum=100 4096",
        "transport=QNX named local IPC, separate server and feed processes", "feed_exit=0",
    ]
    for role in ("fixture", "expected", "verdicts"):
        checksum, size = posix_cksum(packet[role])
        fake_receipt.append(f"{role}_cksum={checksum} {size}")
    packet["receipt"] = ("\n".join(fake_receipt) + "\n").encode("ascii")
    return packet


class EpisodeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "root"
        self.root.mkdir()
        self.paths = {}
        self.put({k: BASE[k] for k in ("fixture", "verdicts")})

    def put(self, packet):
        for role, content in packet.items():
            name = self.paths.setdefault(role, role + ".data")
            (self.root / name).write_bytes(content)

    def cli(self, command, *extra, paths=None):
        # Run the public command, not an in-process facade.
        selected = paths if paths is not None else self.paths
        argv = [sys.executable, str(CLI), command, "--root", str(self.root)]
        for role, path in selected.items():
            argv.extend(("--" + role.replace("_", "-"), path))
        return subprocess.run(argv + list(extra), capture_output=True, timeout=5)

    def manifest(self, kind="host-synthetic", *extra):
        p = self.cli("create", "--kind", kind, *extra)
        self.assertEqual(p.returncode, 0, p.stderr.decode())
        self.assertEqual(p.stderr, b"")
        (self.root / "manifest.json").write_bytes(p.stdout)
        return json.loads(p.stdout)

    def verification(self, *extra, expect=0, paths=None):
        p = self.cli("verify", "--manifest", "manifest.json", *extra, paths=paths)
        self.assertEqual(p.returncode, expect, (p.stdout, p.stderr))
        self.assertEqual(p.stderr, b"")
        return json.loads(p.stdout)

    def test_manifest_stable_despite_read_order_path_and_mtime(self):
        first = self.cli("create", "--kind", "host-synthetic")
        self.assertEqual(first.returncode, 0, first.stderr)
        fixture = self.root / self.paths["fixture"]
        fixture.rename(self.root / "nested fixture.csv")
        self.paths["fixture"] = "nested fixture.csv"
        os.utime(self.root / self.paths["fixture"], (1, 1))
        second = self.cli("create", "--kind", "host-synthetic",
                          paths=dict(reversed(list(self.paths.items()))))
        self.assertEqual(first.stdout, second.stdout)
        self.assertNotIn(b"nested fixture", second.stdout)
        self.assertEqual(json.loads(second.stdout)["run"]["evidence_scope"], "synthetic-host-only")

    def test_successful_roundtrip_and_external_id(self):
        m = self.manifest("host-synthetic", "--source-revision", "A" * 40)
        self.assertEqual(m["run"]["source_revision_user_supplied"], "a" * 40)
        self.assertTrue(m["run"]["integrity_only"])
        report = self.verification("--expect-id", m["episode_id"])
        self.assertEqual(report["status"], "match")
        self.assertTrue(report["independent_id_checked"])
        self.assertEqual(report["changes"], [])

    def test_unrelated_files_ignored_even_if_nonregular(self):
        os.mkfifo(self.root / "must-not-open")
        m = self.manifest()
        self.assertEqual(m["run"]["records"], 4)
        self.assertEqual(self.verification()["status"], "match")
        self.assertNotIn("must-not-open", str(m))

    def test_changed_value_reports_one_position_without_data(self):
        self.manifest()
        self.put({"fixture": BASE["fixture"].replace(b"481", b"991")})
        report = self.verification(expect=1)
        entry, = report["changes"]
        self.assertEqual(entry["role"], "fixture")
        self.assertEqual(entry["records"]["first_positions"], [1])
        self.assertEqual(entry["records"]["positions_changed"], 1)
        self.assertNotIn("sample,991", str(report))
        self.assertEqual(report["errors"], [])

    def test_changed_valid_decision_reports_record_and_oracle_error(self):
        self.put({"expected": BASE["expected"]})
        self.manifest()
        self.put({"verdicts": BASE["verdicts"].replace(b"CONTINUE,clear", b"HOLD,recovering")})
        report = self.verification(expect=1)
        self.assertEqual(report["changes"][0]["records"]["first_positions"], [2])
        self.assertIn("expected identity or verdict differs at record 2", report["errors"][0]["message"])

    def test_changed_format_retains_row_identity_but_raw_digest_differs(self):
        self.manifest()
        self.put({"verdicts": BASE["verdicts"].replace(b"\n", b"\r\n")})
        report = self.verification(expect=1)
        change, = report["changes"]
        self.assertNotEqual(change["expected_sha256"], change["actual_sha256"])
        self.assertEqual(change["records"]["positions_changed"], 0)
        self.assertEqual(report["errors"], [])

    def test_record_preview_is_bounded_and_reports_missing_positions(self):
        f = b"tick,epoch,seq,kind,value\n" + b"".join(
            f"{i},1,{i},sample,450\n".encode() for i in range(1, 21))
        v = b"tick,epoch,seq,verdict,reason\n" + b"".join(
            f"{i},1,{i},HOLD,recovering\n".encode() for i in range(1, 21))
        self.put({"fixture": f, "verdicts": v})
        self.manifest()
        self.put({"fixture": b"\n".join(f.splitlines()[:9]) + b"\n"})
        r = self.verification(expect=1)
        change, = r["changes"]
        self.assertEqual(change["records"]["positions_changed"], 12)
        self.assertEqual(change["records"]["first_positions"], list(range(9, 9 + ROW_CHANGE_PREVIEW)))
        self.assertIn("row counts differ", r["errors"][0]["message"])

    def test_missing_artifact_and_oversized_artifact_both_reported(self):
        self.manifest()
        (self.root / self.paths["fixture"]).unlink()
        with open(self.root / self.paths["verdicts"], "wb") as file:
            file.truncate(MAX_CSV_BYTES + 1)
        r = self.verification(expect=1)
        self.assertEqual([err["role"] for err in r["errors"]], ["fixture", "verdicts"])
        self.assertIn("file", r["errors"][0]["message"].lower())
        self.assertIn("byte limit", r["errors"][1]["message"])

    def test_symbolic_links_are_rejected_at_leaf_and_directory(self):
        outside = self.root.parent / "outside"
        outside.mkdir()
        (outside / "fixture").write_bytes(BASE["fixture"])
        for rel in ("leaflink", "dirlink/fixture"):
            with self.subTest(path=rel):
                if rel == "leaflink":
                    (self.root / rel).symlink_to(outside / "fixture")
                else:
                    (self.root / "dirlink").symlink_to(outside, target_is_directory=True)
                paths = dict(self.paths, fixture=rel)
                p = self.cli("create", "--kind", "host-synthetic", paths=paths)
                self.assertEqual(p.returncode, 1)
                self.assertFalse(p.stdout)

    def test_absolute_and_parent_paths_are_refused(self):
        for path in ("../outside", "/etc/hosts", "./fixture.data", "one/../fixture.data",
                     "one//fixture.data", "one\\fixture.data"):
            with self.subTest(path=path):
                p = self.cli("create", "--kind", "host-synthetic",
                             paths=dict(self.paths, fixture=path))
                self.assertEqual(p.returncode, 1)
                self.assertIn(b"relative", p.stderr)

    def test_fifo_refused_without_waiting_for_a_peer(self):
        os.mkfifo(self.root / "input-fifo")
        p = self.cli("create", "--kind", "host-synthetic",
                     paths=dict(self.paths, fixture="input-fifo"))
        self.assertEqual(p.returncode, 1)
        self.assertIn(b"not a regular file", p.stderr)

    def test_csv_record_and_row_byte_limits(self):
        too_many = BASE["fixture"].splitlines()[0] + b"\n" + b"1,1,1,sample,1\n" * (MAX_ROWS + 1)
        for raw, msg in [(too_many, b"record limit"), (b"x" * 257 + b"\n", b"256 bytes")]:
            with self.subTest(msg=msg):
                self.put({"fixture": raw})
                p = self.cli("create", "--kind", "host-synthetic")
                self.assertEqual(p.returncode, 1)
                self.assertIn(msg, p.stderr)

    def test_csv_refuses_changed_alignment_and_wrong_reason(self):
        for raw, result in [
            (BASE["verdicts"].replace(b"3,1,3,HOLD,gap", b"3,2,3,HOLD,gap"), b"identities differ"),
            (BASE["verdicts"].replace(b"CONTINUE,clear", b"CONTINUE,gap"), b"reason is inconsistent"),
        ]:
            with self.subTest(result=result):
                self.put({"verdicts": raw})
                p = self.cli("create", "--kind", "host-synthetic")
                self.assertEqual(p.returncode, 1)
                self.assertIn(result, p.stderr)

    def test_manifest_edit_and_duplicate_keys_refused_before_artifact_reads(self):
        m = self.manifest()
        (self.root / self.paths["fixture"]).unlink()
        m["run"]["records"] += 1
        target = self.root / "manifest.json"
        target.write_bytes(canonical_json(m))
        p = self.cli("verify", "--manifest", "manifest.json")
        self.assertEqual(p.returncode, 1)
        self.assertIn(b"content ID", p.stderr)
        target.write_bytes(b'{"schema":"some","schema":"other"}')
        p = self.cli("verify", "--manifest", "manifest.json")
        self.assertEqual(p.returncode, 1)
        self.assertIn(b"repeated JSON keys", p.stderr)

    def test_manifest_size_cap(self):
        file = self.root / "manifest.json"
        with file.open("wb") as stream:
            stream.truncate(MAX_MANIFEST_BYTES + 1)
        p = self.cli("verify", "--manifest", "manifest.json")
        self.assertEqual(p.returncode, 1)
        self.assertIn(b"byte limit", p.stderr)

    def test_modified_manifest_and_artifacts_do_not_match_old_pinned_id(self):
        before = self.manifest()
        self.put({"fixture": BASE["fixture"].replace(b"481", b"482")})
        after = self.manifest()
        self.assertNotEqual(before["episode_id"], after["episode_id"])
        p = self.cli("verify", "--manifest", "manifest.json", "--expect-id", before["episode_id"])
        self.assertEqual(p.returncode, 1)
        self.assertIn(b"separately supplied", p.stderr)

    def test_recomputed_manifest_with_false_metadata_flag_fails(self):
        m = self.manifest()
        del m["episode_id"]
        m["run"]["integrity_only"] = False
        (self.root / "manifest.json").write_bytes(canonical_json({**m, "episode_id": content_id(m)}))
        report = self.verification(expect=1)
        self.assertEqual(report["changes"], [])
        self.assertIn("recorded run metadata does not match", report["errors"][0]["message"])

    def test_manifest_cannot_direct_filesystem_reads(self):
        m = self.manifest()
        del m["episode_id"]
        m["artifacts"]["fixture"]["path"] = "/etc/hosts"
        (self.root / "manifest.json").write_bytes(canonical_json({**m, "episode_id": content_id(m)}))
        p = self.cli("verify", "--manifest", "manifest.json")
        self.assertEqual(p.returncode, 1)
        self.assertIn(b"invalid manifest artifact entry", p.stderr)

    def test_host_cannot_be_promoted_without_complete_capture(self):
        m = self.manifest()
        self.assertEqual(m["run"]["evidence_scope"], "synthetic-host-only")
        p = self.cli("create", "--kind", "qnx-capture")
        self.assertIn(b"missing required artifact role(s)", p.stderr)
        del m["episode_id"]
        m["run"]["kind"] = "qnx-capture"
        (self.root / "manifest.json").write_bytes(canonical_json({**m, "episode_id": content_id(m)}))
        p = self.cli("verify", "--manifest", "manifest.json")
        self.assertEqual(p.returncode, 1)
        self.assertIn(b"missing required artifact role(s)", p.stderr)

    def test_fabricated_qnx_schema_roundtrip_claims_remain_unsigned(self):
        self.put(_test_only_qnx_packet())
        m = self.manifest("qnx-capture")
        self.assertEqual(m["run"]["evidence_scope"], "unsigned-synthetic-qnx-capture")
        self.assertEqual(m["run"]["platform_claimed"], "QNX")
        self.assertEqual(m["run"]["binary_cksum_reported"], [100, 4096])
        self.assertTrue(m["run"]["expected_decisions_checked"])
        self.assertTrue(m["run"]["integrity_only"])
        self.assertEqual(self.verification()["status"], "match")

    def test_incomplete_mismatched_or_non_qnx_receipts_refused(self):
        original = _test_only_qnx_packet()
        for role, raw, why in [
            ("status", b"INCOMPLETE\n", b"did not complete"),
            ("fixture", BASE["fixture"].replace(b"481", b"484"), b"recorded cksum"),
            ("server_stderr", b"not ready\n", b"ready marker"),
            ("comparison", b"4 observations matched (4 HOLD, 0 CONTINUE)\n", b"row-count summary"),
            ("timing_summary", original["timing_summary"].replace(b"mean_ns=108", b"mean_ns=101"), b"measured round"),
            ("timings", original["timings"].replace(b"2,105", b"9,105"), b"numbered in order"),
            ("receipt", original["receipt"].replace(b"platform=QNX", b"platform=Linux"), b"expected a successful QNX 8"),
            ("receipt", original["receipt"].replace(b"00:06Z", b"00:04Z"), b"before start time"),
        ]:
            with self.subTest(role=role, why=why):
                self.put({**original, role: raw})
                p = self.cli("create", "--kind", "qnx-capture")
                self.assertEqual(p.returncode, 1, (p.stdout, p.stderr))
                self.assertIn(why, p.stderr)

    @unittest.skipUnless(shutil.which("cksum"), "POSIX cksum command unavailable")
    def test_crc_matches_system_for_multi_byte_length(self):
        for data in (b"", b"123456789", b"\037\377" * 131):
            with self.subTest(size=len(data)):
                p = subprocess.run(["cksum"], input=data, capture_output=True, check=True, timeout=5)
                self.assertEqual(posix_cksum(data), tuple(map(int, p.stdout.split())))


if __name__ == "__main__":
    unittest.main()
