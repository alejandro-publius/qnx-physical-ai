"""Strict data readers for Parcel Sentinel evidence. No subprocesses or writes."""

from datetime import datetime
import hashlib
import os
import re
import stat


MAX_CSV_BYTES = 2 * 1024 * 1024
MAX_TEXT_BYTES = 8192
MAX_LOG_BYTES = 64 * 1024
MAX_MANIFEST_BYTES = 4 * 1024 * 1024
MAX_ROWS = 10_000
MAX_ROW_BYTES = 256
INT32_MAX = (1 << 31) - 1
INT64_MAX = (1 << 63) - 1
SHA256 = re.compile(r"[0-9a-f]{64}", re.ASCII)
REVISION = re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", re.IGNORECASE | re.ASCII)
CSV_HEADERS = {
    "fixture": b"tick,epoch,seq,kind,value",
    "verdicts": b"tick,epoch,seq,verdict,reason",
    "expected": b"tick,epoch,seq,verdict",
    "timings": b"record,roundtrip_ns",
}
BASE_ROLES = {"fixture", "verdicts"}
QNX_ROLES = BASE_ROLES | {
    "expected", "receipt", "status", "comparison", "timings",
    "timing_summary", "server_stdout", "server_stderr",
}
ROLE_LIMITS = {
    **{role: MAX_CSV_BYTES for role in CSV_HEADERS},
    **{role: MAX_LOG_BYTES for role in ("server_stdout", "server_stderr")},
    **{role: MAX_TEXT_BYTES for role in ("receipt", "status", "comparison", "timing_summary")},
}
HOLD_REASONS = {b"recovering", b"near", b"wrong_epoch", b"seq_gap", b"stale_seq",
                b"stale_tick", b"restart", b"gap"}
RECEIPT_FIELDS = {
    "platform", "release", "machine", "processor", "source_revision_user_supplied",
    "started_utc", "finished_utc", "binary_cksum", "fixture_cksum", "expected_cksum",
    "transport", "feed_exit", "verdicts_cksum",
}


class EvidenceError(ValueError):
    """Bounded local evidence error, without quoting untrusted content."""


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def path_parts(relative):
    """A POSIX-style path from operator input, never from the evidence being read."""
    parts = relative.split("/")
    if (len(relative) > 1024 or len(parts) > 24 or "\\" in relative or
            ":" in relative or not relative.isprintable() or
            any(p in {"", ".", ".."} or len(p.encode("utf-8", "surrogatepass")) > 255
                for p in parts)):
        raise EvidenceError("use a simple relative file path inside --root")
    return parts


class ScopedReader:
    """Read only explicit regular files, without following descendant symlinks."""

    def __init__(self, root):
        self.root = root

    def __enter__(self):
        if not all(hasattr(os, name) for name in ("O_DIRECTORY", "O_NOFOLLOW", "O_NONBLOCK")):
            raise EvidenceError("this command needs POSIX directory-relative file reads")
        self.root_fd = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY)
        return self

    def __exit__(self, *_):
        os.close(self.root_fd)

    def read(self, relative, limit):
        parts = path_parts(relative)
        fd = os.dup(self.root_fd)
        try:
            for part in parts[:-1]:
                child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                os.close(fd)
                fd = child
            leaf = parts[-1]
            selected = os.stat(leaf, dir_fd=fd, follow_symlinks=False)
            if not stat.S_ISREG(selected.st_mode):
                raise EvidenceError("not a regular file")
            flags = os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW | getattr(os, "O_NOCTTY", 0)
            file_fd = os.open(leaf, flags, dir_fd=fd)
        finally:
            os.close(fd)
        with os.fdopen(file_fd, "rb") as stream:
            before = os.fstat(stream.fileno())
            if not stat.S_ISREG(before.st_mode):
                raise EvidenceError("not a regular file")
            if (before.st_dev, before.st_ino) != (selected.st_dev, selected.st_ino):
                raise EvidenceError("selected path was replaced while opening")
            if before.st_size > limit:
                raise EvidenceError(f"file exceeds the {limit}-byte limit")
            raw = stream.read(limit + 1)
            after = os.fstat(stream.fileno())
        if len(raw) > limit:
            raise EvidenceError(f"file exceeds the {limit}-byte limit")
        fingerprint = lambda s: (s.st_size, s.st_mtime_ns, s.st_ctime_ns)
        if fingerprint(before) != fingerprint(after) or len(raw) != before.st_size:
            raise EvidenceError("file changed while it was being read")
        return raw


def ascii_lines(raw, limit=MAX_ROW_BYTES):
    if not raw:
        return []
    if raw.endswith(b"\r"):
        raise EvidenceError("line uses a bare carriage return")
    lines = raw.split(b"\n")
    if lines[-1] == b"":
        lines.pop()
    result = []
    for line in lines:
        line = line[:-1] if line.endswith(b"\r") else line
        if len(line) > limit or any(c < 32 or c > 126 for c in line):
            raise EvidenceError(f"line contains nonprintable data or exceeds {limit} bytes")
        result.append(line)
    return result


def csv_records(raw):
    if raw.count(b"\n") > MAX_ROWS + 1:
        raise EvidenceError(f"CSV exceeds the {MAX_ROWS}-record limit")
    lines = ascii_lines(raw)
    if not 1 <= len(lines) - 1 <= MAX_ROWS:
        raise EvidenceError(f"CSV must contain one header and 1–{MAX_ROWS} records")
    return lines[0], lines[1:]


def uint(raw, maximum, minimum=0):
    if not re.fullmatch(rb"(?:0|[1-9][0-9]{0,18})", raw):
        raise EvidenceError("not a canonical unsigned decimal")
    value = int(raw)
    if not minimum <= value <= maximum:
        raise EvidenceError("numeric field outside the allowed range")
    return value


def observation_rows(role, payload):
    head, csv = payload
    if head != CSV_HEADERS[role]:
        raise EvidenceError(f"{role}: unexpected CSV header")
    output = []
    for i, line in enumerate(csv, 1):
        try:
            fields = line.split(b",")
            if len(fields) != len(head.split(b",")):
                raise EvidenceError("wrong number of columns")
            if role == "timings":
                if uint(fields[0], MAX_ROWS, 1) != i:
                    raise EvidenceError("timing records must be numbered in order")
                output.append(uint(fields[1], INT64_MAX))
                continue
            identity = tuple(uint(v, INT32_MAX, 1) for v in fields[:3])
            if role == "fixture":
                kind = fields[3]
                value = uint(fields[4], INT32_MAX)
                if kind not in {b"sample", b"restart", b"gap"} or kind != b"sample" and value:
                    raise EvidenceError("invalid observation kind or nonzero marker")
                output.append((identity, kind))
                continue
            verdict = fields[3]
            if verdict not in {b"HOLD", b"CONTINUE"}:
                raise EvidenceError("invalid decision")
            if len(fields) == 5 and (
                    verdict == b"CONTINUE" and fields[4] != b"clear" or
                    verdict == b"HOLD" and fields[4] not in HOLD_REASONS):
                raise EvidenceError("reason is inconsistent with verdict")
            output.append((identity, verdict))
        except EvidenceError as exc:
            raise EvidenceError(f"{role} record {i}: {exc}") from exc
    return output


def _crc_table():
    table = []
    for byte in range(256):
        crc = byte << 24
        for _ in range(8):
            crc = ((crc << 1) ^ (0x04C11DB7 if crc & 0x80000000 else 0)) & 0xffffffff
        table.append(crc)
    return table


_CRC_TABLE = _crc_table()


def posix_cksum(data):
    """POSIX cksum(1), a receipt cross-check, not a cryptographic checksum."""
    crc = 0
    length = len(data)
    for byte in data + length.to_bytes((length.bit_length() + 7) // 8, "little"):
        crc = ((crc << 8) & 0xffffffff) ^ _CRC_TABLE[(crc >> 24) ^ byte]
    return crc ^ 0xffffffff, length


def _keys(raw, required, role):
    values = {}
    for line in ascii_lines(raw):
        key, delimiter, value = line.decode("ascii").partition("=")
        if not delimiter or not value or key not in required or key in values:
            raise EvidenceError(f"{role}: invalid, repeated or unknown field")
        values[key] = value
    if set(values) != required:
        raise EvidenceError(f"{role}: missing required fields")
    return values


def _date(value):
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", value):
        raise EvidenceError("receipt: expected an explicit UTC timestamp")
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError as exc:
        raise EvidenceError("receipt: invalid UTC calendar time") from exc


def _checksum(value):
    columns = value.encode("ascii").split()
    if len(columns) != 2:
        raise EvidenceError("receipt: expected checksum and byte count")
    return (uint(columns[0], (1 << 32) - 1), uint(columns[1], INT64_MAX))


def _qnx_metadata(blobs, parsed, n, holds):
    if ascii_lines(blobs["status"]) != [b"PASS"]:
        raise EvidenceError("status: the guest capture did not complete with PASS")
    if ascii_lines(blobs["server_stderr"], 1024).count(b"parcel-replay-v1 ready") != 1:
        raise EvidenceError("server_stderr: missing a single named-service ready marker")
    receipt = _keys(blobs["receipt"], RECEIPT_FIELDS, "receipt")
    transport = "QNX named local IPC, separate server and feed processes"
    if (receipt["platform"] != "QNX" or not re.fullmatch(r"8(?:\.[A-Za-z0-9_-]+){0,4}", receipt["release"])
            or receipt["feed_exit"] != "0" or receipt["transport"] != transport):
        raise EvidenceError("receipt: expected a successful QNX 8 local IPC feed")
    for k in ("release", "machine", "processor"):
        if not re.fullmatch(r"[A-Za-z0-9_+.-]{1,48}", receipt[k]):
            raise EvidenceError(f"receipt: invalid {k} token")
    revision = receipt["source_revision_user_supplied"]
    if not REVISION.fullmatch(revision):
        raise EvidenceError("receipt: expected a full claimed source revision")
    if _date(receipt["started_utc"]) > _date(receipt["finished_utc"]):
        raise EvidenceError("receipt: finish time is before start time")
    binary_crc, binary_bytes = _checksum(receipt["binary_cksum"])
    if not binary_bytes:
        raise EvidenceError("receipt: executable size cannot be zero")
    for role in ("fixture", "expected", "verdicts"):
        if _checksum(receipt[f"{role}_cksum"]) != posix_cksum(blobs[role]):
            raise EvidenceError(f"receipt: {role} bytes disagree with its recorded cksum")
    expectation = f"{n} observations matched ({holds} HOLD, {n - holds} CONTINUE)"
    if ascii_lines(blobs["comparison"]) != [expectation.encode("ascii")]:
        raise EvidenceError("comparison: expected the exact successful row-count summary")
    timings = parsed["timings"]
    if len(timings) != n:
        raise EvidenceError("timings: result count differs from observation count")
    timing_summary = _keys(blobs["timing_summary"], {"observed_count", "min_ns", "mean_ns", "max_ns"},
                           "timing_summary")
    t = {k: uint(v.encode("ascii"), INT64_MAX) for k, v in timing_summary.items()}
    if (t["observed_count"] != n or t["min_ns"] != min(timings) or t["max_ns"] != max(timings)
            or not t["min_ns"] <= t["mean_ns"] <= t["max_ns"]
            or abs(t["mean_ns"] * n - sum(timings)) > n // 2):
        raise EvidenceError("timing_summary: values disagree with the measured round trips")
    return {
        "platform_claimed": "QNX", "release_claimed": receipt["release"],
        "machine_claimed": receipt["machine"], "processor_claimed": receipt["processor"],
        "source_revision_user_supplied": revision.lower(), "transport_claimed": transport,
        "started_utc_claimed": receipt["started_utc"], "finished_utc_claimed": receipt["finished_utc"],
        "binary_cksum_reported": [binary_crc, binary_bytes],
        "evidence_scope": "unsigned-synthetic-qnx-capture",
    }


def check_episode(kind, revision, blobs, records):
    parsed = {role: observation_rows(role, entries) for role, entries in records.items()}
    fixture, verdicts = parsed["fixture"], parsed["verdicts"]
    if len(fixture) != len(verdicts):
        raise EvidenceError("fixture and verdict row counts differ")
    for i, ((expected_id, _), (actual_id, _)) in enumerate(zip(fixture, verdicts), 1):
        if expected_id != actual_id:
            raise EvidenceError(f"fixture and verdict identities differ at record {i}")
    if "expected" in parsed:
        expected = parsed["expected"]
        if len(expected) != len(verdicts):
            raise EvidenceError("expected and verdict row counts differ")
        for i, (want, got) in enumerate(zip(expected, verdicts), 1):
            if want != got:
                raise EvidenceError(f"expected identity or verdict differs at record {i}")
    holds = sum(verdict == b"HOLD" for _, verdict in verdicts)
    n = len(verdicts)
    if kind == "qnx-capture":
        if not 0 < holds < n:
            raise EvidenceError("QNX capture comparison requires both HOLD and CONTINUE")
        run = _qnx_metadata(blobs, parsed, n, holds)
    else:
        if revision is not None and (not isinstance(revision, str) or not REVISION.fullmatch(revision)):
            raise EvidenceError("source revision must be a full 40- or 64-digit git hash")
        run = {
            "evidence_scope": "synthetic-host-only",
            "source_revision_user_supplied": revision.lower() if revision else None,
        }
    return {**run, "kind": kind, "integrity_only": True, "records": n, "hold": holds,
            "continue": n - holds, "expected_decisions_checked": "expected" in parsed}
