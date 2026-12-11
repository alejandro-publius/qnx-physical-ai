#!/usr/bin/env python3
"""Create or verify a read-only Parcel Sentinel evidence manifest."""

import argparse
import itertools
import json
import sys

# The CLI itself does not write Python cache files.
if __name__ == "__main__":
    sys.dont_write_bytecode = True

from artifacts import (
    BASE_ROLES, CSV_HEADERS, MAX_MANIFEST_BYTES, MAX_ROWS, QNX_ROLES, ROLE_LIMITS,
    SHA256, EvidenceError, ScopedReader, check_episode, csv_records, path_parts, sha256,
)


SCHEMA = "parcel-sentinel/episode-v1"
KINDS = ("host-synthetic", "qnx-capture")
ROW_CHANGE_PREVIEW = 8


def canonical_json(value):
    return json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode("ascii")


def content_id(payload):
    return "sha256:" + sha256(SCHEMA.encode("ascii") + b"\0" + canonical_json(payload))


def _row_hash(line):
    return sha256(b"parcel-sentinel/record-v1\0" + line)


def _error_message(exc):
    return exc.strerror if isinstance(exc, OSError) else str(exc)


def snapshot(reader, paths):
    """Read only selected roles; preserve raw checksums even if CSV framing fails."""
    blobs, files, parsed, errors = {}, {}, {}, []
    for role, path in sorted(paths.items()):
        try:
            raw = reader.read(path, ROLE_LIMITS[role])
            blobs[role] = raw
            entry = files[role] = {"bytes": len(raw), "sha256": sha256(raw)}
            if role in CSV_HEADERS:
                parsed[role] = csv_records(raw)
                entry["record_sha256"] = [_row_hash(line) for line in parsed[role][1]]
        except (OSError, EvidenceError) as exc:
            errors.append({"role": role, "message": _error_message(exc)})
    return blobs, files, parsed, errors


def _role_check(kind, roles):
    required = QNX_ROLES if kind == "qnx-capture" else BASE_ROLES
    allowed = QNX_ROLES if kind == "qnx-capture" else BASE_ROLES | {"expected"}
    if required - roles:
        raise EvidenceError("missing required artifact role(s): " + ", ".join(sorted(required - roles)))
    if roles - allowed:
        raise EvidenceError("unexpected artifact role(s) for this capture kind")


def _validate_paths(paths, manifest_path=None):
    selected = list(paths.values()) + ([manifest_path] if manifest_path is not None else [])
    for path in selected:
        path_parts(path)
    if len(set(selected)) != len(selected):
        raise EvidenceError("a path cannot be assigned to multiple roles")


def create(reader, kind, revision, paths):
    _role_check(kind, set(paths))
    _validate_paths(paths)
    blobs, files, records, errors = snapshot(reader, paths)
    if errors:
        raise EvidenceError("; ".join(f'{err["role"]}: {err["message"]}' for err in errors))
    run = check_episode(kind, revision, blobs, records)
    payload = {"schema": SCHEMA, "run": run, "artifacts": files}
    return {**payload, "episode_id": content_id(payload)}


def _unique_pairs(pairs):
    output = {}
    for key, val in pairs:
        if key in output:
            raise EvidenceError("manifest has repeated JSON keys")
        output[key] = val
    return output


def _bounded_int(raw):
    if len(raw) > 19:
        raise EvidenceError("manifest has an oversized integer")
    return int(raw)


def _reject_number(_):
    raise EvidenceError("manifest uses a noninteger number")


def _read_manifest(data):
    try:
        value = json.loads(data.decode("ascii"), object_pairs_hook=_unique_pairs,
                           parse_int=_bounded_int, parse_float=_reject_number,
                           parse_constant=_reject_number)
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise EvidenceError("manifest is not a valid bounded ASCII JSON object") from exc
    if not isinstance(value, dict) or set(value) != {"schema", "run", "artifacts", "episode_id"}:
        raise EvidenceError("manifest keys do not match schema")
    if value["schema"] != SCHEMA or not isinstance(value["run"], dict) or not isinstance(value["artifacts"], dict):
        raise EvidenceError("manifest schema is unsupported")
    kind = value["run"].get("kind")
    if kind not in KINDS:
        raise EvidenceError("manifest run kind is unsupported")
    entries = value["artifacts"]
    _role_check(kind, set(entries))
    for role, entry in entries.items():
        keys = {"bytes", "sha256", "record_sha256"} if role in CSV_HEADERS else {"bytes", "sha256"}
        if not isinstance(entry, dict) or set(entry) != keys:
            raise EvidenceError(f"{role}: invalid manifest artifact entry")
        if (type(entry["bytes"]) is not int or not 0 <= entry["bytes"] <= ROLE_LIMITS[role]
                or not _is_hash(entry["sha256"])):
            raise EvidenceError(f"{role}: invalid manifest byte count or hash")
        if role in CSV_HEADERS:
            rows = entry["record_sha256"]
            if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_ROWS or not all(map(_is_hash, rows)):
                raise EvidenceError(f"{role}: invalid row-digest index")
    payload = {k: value[k] for k in ("schema", "run", "artifacts")}
    try:
        correct_id = content_id(payload)
    except (ValueError, RecursionError) as exc:
        raise EvidenceError("manifest payload is not canonicalizable") from exc
    if value["episode_id"] != correct_id:
        raise EvidenceError("manifest does not match its own content ID")
    return value


def _is_hash(value):
    return isinstance(value, str) and SHA256.fullmatch(value) is not None


def _changed_rows(before, after):
    first, count = [], 0
    for i, (a, b) in enumerate(itertools.zip_longest(before, after), 1):
        if a != b:
            count += 1
            if len(first) < ROW_CHANGE_PREVIEW:
                first.append(i)
    return {"expected_records": len(before), "actual_records": len(after),
            "positions_changed": count, "first_positions": first}


def verify(reader, manifest_path, expected_id, paths):
    _validate_paths(paths, manifest_path)
    manifest = _read_manifest(reader.read(manifest_path, MAX_MANIFEST_BYTES))
    if expected_id is not None and manifest["episode_id"] != expected_id:
        raise EvidenceError("manifest does not match the separately supplied --expect-id")
    kind = manifest["run"]["kind"]
    _role_check(kind, set(paths))
    wanted = manifest["artifacts"]
    if set(wanted) != set(paths):
        raise EvidenceError("operator-selected role list differs from the manifest role list")
    blobs, measured, records, errors = snapshot(reader, paths)
    changes = []
    for role, got in measured.items():
        want = wanted[role]
        if want != got:
            change = {
                "role": role, "expected_sha256": want["sha256"], "actual_sha256": got["sha256"],
                "expected_bytes": want["bytes"], "actual_bytes": got["bytes"],
            }
            if role in CSV_HEADERS and "record_sha256" in got:
                change["records"] = _changed_rows(want["record_sha256"], got["record_sha256"])
            changes.append(change)
    if not errors:
        try:
            revision = manifest["run"].get("source_revision_user_supplied")
            run = check_episode(kind, revision, blobs, records)
            if canonical_json(run) != canonical_json(manifest["run"]):
                raise EvidenceError("recorded run metadata does not match the parsed evidence")
        except EvidenceError as exc:
            errors.append({"role": "episode", "message": str(exc)})
    return {
        "status": "mismatch" if changes or errors else "match",
        "episode_id": manifest["episode_id"],
        "kind": kind,
        "artifact_count": len(wanted),
        "integrity_only": True,
        "independent_id_checked": expected_id is not None,
        "changes": changes,
        "errors": errors,
    }


def parse_args(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for command in ("create", "verify"):
        p = sub.add_parser(command)
        p.add_argument("--root", required=True, help="directory containing the explicitly selected files")
        for role in sorted(ROLE_LIMITS):
            flag = "--" + role.replace("_", "-")
            detail = "root-relative artifact path"
            if role not in BASE_ROLES:
                detail += " (required for qnx-capture" + ("; optional for host" if role == "expected" else "") + ")"
            p.add_argument(flag, required=role in BASE_ROLES, help=detail)
        if command == "create":
            p.add_argument("--kind", choices=KINDS, required=True)
            p.add_argument("--source-revision", help="full claimed git revision (host only)")
        else:
            p.add_argument("--manifest", required=True, help="root-relative manifest path (read-only)")
            p.add_argument("--expect-id", help="optional sha256:… ID obtained independently")
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    paths = {role: getattr(args, role) for role in ROLE_LIMITS if getattr(args, role) is not None}
    try:
        with ScopedReader(args.root) as reader:
            if args.command == "create":
                if args.kind == "qnx-capture" and args.source_revision is not None:
                    raise EvidenceError("QNX source revision must come from the receipt, not a CLI override")
                result = create(reader, args.kind, args.source_revision, paths)
            else:
                if args.expect_id is not None and (
                        not args.expect_id.startswith("sha256:") or not _is_hash(args.expect_id[7:])):
                    raise EvidenceError("--expect-id must be sha256: followed by 64 lowercase hex digits")
                result = verify(reader, args.manifest, args.expect_id, paths)
        sys.stdout.buffer.write(canonical_json(result) + b"\n")
        return int(result.get("status") == "mismatch")
    except (OSError, EvidenceError) as exc:
        print("episode: " + _error_message(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
