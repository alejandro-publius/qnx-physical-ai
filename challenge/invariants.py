#!/usr/bin/env python3
"""Black-box contract challenge for the local, simulated parcel observation CLI.

Runs a trusted local build only. No third-party inputs, network, guest, or
hardware. Requires Python 3.8+ and uses only its standard library.
"""
import argparse
from collections import defaultdict
from dataclasses import dataclass
import hashlib
from itertools import product
import json
from pathlib import Path
import platform
import subprocess
import sys
from typing import Iterable, List, Tuple

HDR = b"tick,epoch,seq,kind,value"
OUT = b"tick,epoch,seq,verdict,reason\n"
MAX = (1 << 31) - 1
Receipt = Tuple[int, int, int, str, str]
ABSENT: Receipt = (0, 0, 0, "HOLD", "malformed")


def input_row(tick, epoch, sequence, kind, mm):
    return f"{tick},{epoch},{sequence},{kind},{mm}".encode("ascii")


def rec(tick, epoch, sequence, reason):
    return tick, epoch, sequence, ("CONTINUE" if reason == "clear" else "HOLD"), reason


@dataclass(frozen=True)
class Case:
    group: str
    name: str
    payload: bytes
    want: Tuple[Receipt, ...]

    def expected_output(self):
        return OUT + b"".join((",".join(map(str, row))+"\n").encode("ascii") for row in self.want)


def make(group, name, rows, wanted, *, header=True, lf=b"\n", tail=True):
    body = ([HDR] if header else []) + list(rows)
    return Case(group, name, lf.join(body) + (lf if tail and body else b""), tuple(wanted))


START = (input_row(1,1,1,"sample",310), input_row(2,1,2,"sample",300))
START_EXPECTED = (rec(1,1,1,"recovering"), rec(2,1,2,"clear"))
AFTER_BAD = (input_row(3,1,3,"sample",300), input_row(4,1,4,"sample",MAX))
AFTER_BAD_EXPECTED = (rec(3,1,3,"recovering"), rec(4,1,4,"clear"))


def one_bad(group, name, bad, *, lf=b"\n"):
    # A rejected line appears between complete, identity-proving sequences.
    # On return from the bad record the original tick AND seq must still work;
    # that first good observation alone must not inherit an earlier witness.
    return make(group,name,START+(bad,)+AFTER_BAD,
                START_EXPECTED+(ABSENT,)+AFTER_BAD_EXPECTED,lf=lf)


def lexical_matrix() -> Iterable[Case]:
    template = [b"3", b"1", b"3", b"sample", b"300"]
    rejected = {
        "empty": b"", "negative": b"-1", "plus": b"+1", "int32_over": b"2147483648",
        "uint32_end": b"4294967295", "too_many_digits": b"00000000001",
        "decimal_point": b"1.0", "exponent": b"1e0", "hex_prefix": b"0x1",
        "embedded_space": b"1 0", "leading_space": b" 1", "trailing_tab": b"1\t",
        "fullwidth_digit": "１".encode("utf-8"), "arabic_digit": "١".encode("utf-8"),
        "quoted": b'"1"',
    }
    for index, field in ((0,"tick"), (1,"epoch"), (2,"seq"), (4,"distance")):
        tokens = dict(rejected)
        if index != 4:
            tokens["zero"] = b"0"
        for label, token in tokens.items():
            fields = list(template)
            fields[index] = token
            yield one_bad("lexical",field+"_"+label,b",".join(fields))
    for name, data in {
        "unknown-kind": b"3,1,3,missing,301", "mixed-case-kind": b"3,1,3,Sample,301",
        "leading-space-kind": b"3,1,3, sample,301", "trailing-space-kind": b"3,1,3,sample ,301",
        "empty-field": b"3,1,3,sample,", "trailing-field": b"3,1,3,sample,300,",
        "time-field-cr": b"3\r,1,3,sample,300", "nonzero-gap": b"3,1,3,gap,1",
        "nonzero-restart": b"2147483647,2,1,restart,2147483647",
        "one-too-many-delimiters": b"3,1,,3,sample,301",
    }.items():
        yield one_bad("lexical",name,data)


def record_boundaries() -> Iterable[Case]:
    yield Case("framing","empty-stream",b"",())
    yield Case("framing","exact-header-at-eof",HDR,())
    yield make("framing","headerless-no-final-newline",START,START_EXPECTED,header=False,tail=False)
    yield make("framing","crlf-no-final-newline",START,START_EXPECTED,lf=b"\r\n",tail=False)
    yield Case("framing","a-terminal-cr-is-one-row-ending",START[0]+b"\n"+START[1]+b"\r",START_EXPECTED)
    yield Case("framing","empty-trailing-row-is-distinct",b"\n".join(START)+b"\n\n",
               START_EXPECTED+(ABSENT,))
    yield Case("framing","alternate-line-endings",
               HDR+b"\r\n"+START[0]+b"\n"+START[1]+b"\r\n",START_EXPECTED)
    for label, raw in {
        "blank": b"",
        "header-only-first": HDR,
        "tab-and-space": b"\t  ",
        "vertical-tab": b"\x0b",
        "zero-width-space": "\u200b".encode("utf-8"),
        "valid-looking-after-embedded-cr": b"discard\r3,1,3,sample,300",
        "doubled-trailing-cr": b"3,1,3,sample,300\r\r",
        "utf8-bom-on-data": b"\xef\xbb\xbf3,1,3,sample,300",
        "null-embedded-in-row": b"3,1,3,sample,\x00300",
        "null-at-end-of-row": b"3,1,3,sample,300\x00",
    }.items():
        yield one_bad("framing",label,raw)
    # The maximum accepted line buffer is 191 bytes prior to CR removal.
    # Canonical field lengths force valid records to be much shorter; all
    # these are intentionally invalid formatting, not memory/perf stress.
    for n in (17,48,189,190,191,192,193,255,1024,4096):
        padding = n-len(AFTER_BAD[0])
        if padding <= 0:
            raise ValueError("A malformed framing probe must have visible padding")
        bad = b" " * padding + AFTER_BAD[0]
        for ending in (b"\n",b"\r\n"):
            yield one_bad("framing",f"length-{n}-{ending.hex()}",bad,lf=ending)
    yield Case("framing","long-last-record-at-eof",START[0]+b"\n"+START[1]+b"\n"+b" "*4096,
               START_EXPECTED+(ABSENT,))
    yield Case("framing","bom-does-not-masquerade-as-header",
               b"\xef\xbb\xbf"+HDR+b"\n"+b"\n".join(START), (ABSENT,)+START_EXPECTED)


def examples(group, name, rows_and_why):
    lines, wanted = [], []
    for entry in rows_and_why:
        if isinstance(entry, bytes):
            lines.append(entry)
            wanted.append(ABSENT)
        else:
            t,e,s,k,v,reason = entry
            lines.append(input_row(t,e,s,k,v))
            wanted.append(rec(t,e,s,reason))
    return make(group,name,lines,wanted)


def semantic_edges() -> Iterable[Case]:
    yield examples("edge","zero-near-equality-and-max-distance",[
        (1,1,1,"sample",0,"near"), (2,1,2,"sample",1,"near"),
        (3,1,3,"sample",298,"near"), (4,1,4,"sample",299,"near"),
        (5,1,5,"sample",300,"recovering"), (6,1,6,"sample",301,"clear"),
        (7,1,7,"sample",MAX-1,"clear"), (8,1,8,"sample",MAX,"clear"),
    ])
    yield examples("edge","tick-ceiling-does-not-wrap",[
        (MAX-2,1,1,"sample",300,"recovering"), (MAX-1,1,2,"sample",300,"clear"),
        (MAX,1,3,"sample",MAX,"clear"), (MAX,2,1,"restart",0,"stale_tick"),
        b"2147483648,2,1,restart,0", (1,1,4,"sample",MAX,"stale_tick")
    ])
    yield examples("edge","seq-ceiling-clears-only-after-valid-restart",[
        (1,2,MAX-2,"restart",0,"restart"),
        (2,2,MAX-1,"sample",300,"recovering"), (3,2,MAX,"sample",300,"clear"),
        b"4,2,2147483648,sample,300", (5,2,1,"sample",MAX,"stale_seq"),
        (4,3,1,"restart",0,"restart"), (5,3,2,"sample",300,"recovering"),
        (6,3,3,"sample",300,"clear")
    ])
    yield examples("edge","large-wrong-epoch-not-a-committed-tick",[
        (1,1,1,"sample",300,"recovering"),
        (MAX,MAX,2,"sample",MAX,"wrong_epoch"),(MAX,MAX,1,"restart",0,"wrong_epoch"),
        (2,1,2,"sample",300,"recovering"), (3,1,3,"sample",300,"clear"),
        (4,2,1,"restart",0,"restart"), (9,1,4,"sample",MAX,"wrong_epoch"),
        (5,2,2,"sample",300,"recovering"), (6,2,3,"sample",300,"clear")
    ])
    yield examples("edge","restart-anchor-is-a-committed-record",[
        (2,2,41,"restart",0,"restart"), (2,2,42,"sample",MAX,"stale_tick"),
        (3,2,41,"sample",MAX,"stale_seq"), (3,2,42,"sample",300,"recovering"),
        b"2147483647,3,1,restart,1", (4,2,43,"sample",300,"recovering"),
        (5,2,44,"sample",300,"clear"), (6,3,5,"restart",0,"restart"),
        (7,3,6,"sample",300,"recovering"), (8,3,7,"sample",300,"clear")
    ])
    yield make("edge","full-ten-digit-padding",(
        b"0000000001,0000000001,0000000001,sample,0000000300",
        b"0000000002,0000000001,0000000002,sample,0000000301"),
        START_EXPECTED)


# Construct scenarios from named transitions rather than making a second CSV
# parser. A generator-side ledger is only used to choose legal/rejected IDs.
# Clearance is independently labeled by the last two authored symbols.
SYMBOLS = "WNGSDTFREM"


def scripted(symbols):
    tick, epoch, seq = 0, 1, 0
    rows, wanted = [], []
    witnesses = ""
    for label in symbols:
        t,e,s,kind,mm = tick+3,epoch,seq+1,"sample",300
        accepted = label in "WNGSR"
        if label == "W":
            mm += t % 11
        elif label == "N":
            mm = 299
        elif label == "G":
            kind,mm = "gap",0
        elif label == "S":
            s += 3
        elif label == "D":
            t,s = tick+70,seq
        elif label == "T":
            t = tick
        elif label == "F":
            t,e = tick+700,epoch+1
        elif label == "R":
            e,s,kind,mm = epoch+1,7,"restart",0
        elif label == "E":
            t,e = tick+300,epoch-1
            if e < 1:
                raise ValueError("Choose an old-epoch action after a restart")
        elif label != "M":
            raise ValueError(label)
        witnesses = (witnesses + label)[-2:]
        if label == "M":
            rows.append(b"not-a-numeric-record")
            wanted.append(ABSENT)
            continue
        if accepted:
            tick,epoch,seq = t,e,s
        reasons = dict(N="near",G="gap",S="seq_gap",D="stale_seq",T="stale_tick",
                       F="wrong_epoch",R="restart",E="wrong_epoch")
        why = ("clear" if witnesses == "WW" else "recovering") if label == "W" else reasons[label]
        rows.append(input_row(t,e,s,kind,mm))
        wanted.append(rec(t,e,s,why))
    return rows,wanted


def compositions() -> Iterable[Case]:
    for symbols in product(SYMBOLS, repeat=3):
        name = "".join(symbols)
        rows,wanted = scripted("RWW"+name+"WW")
        yield make("transition",name,rows,wanted)


def transform(rows, receipts, flags):
    rewritten, translated = [], []
    for raw, (t,e,s,verdict,reason) in zip(rows,receipts):
        prev, mm = raw.rsplit(b",",1)
        kind = prev.rsplit(b",",1)[1].decode("ascii")
        value = int(mm)
        if "time" in flags:
            t = t*t+11   # only ordering (including equality) should matter
        if "anchor" in flags:
            s += 17*(e-1)  # start epoch stays fixed; later restarts set anchors
        if "distance" in flags and kind == "sample":
            value = MAX if value >= 300 else 0
        if "padding" in flags:
            payload = f"{t:010d},{e:010d},{s:010d},{kind},{value:010d}".encode("ascii")
        else:
            payload = input_row(t,e,s,kind,value)
        rewritten.append(payload)
        translated.append((t,e,s,verdict,reason))
    return rewritten,translated


def metamorphic() -> Iterable[Case]:
    modes = (
        ("clock", ("time",)), ("contents", ("distance",)), ("anchors", ("anchor",)),
        ("padding", ("padding",)), ("crlf-headerless-eof", ("crlf",)),
        ("combined", ("time","distance","anchor","padding","crlf")),
    )
    for i,seq in enumerate(("WWNRWWGWWSDWWFWWERRWWTWW","RWWDDTWWGSWWEREWWFWW",
                            "WNRWWFWRGGWWTWEWW","RWWWWW", "RNRNTWRWWWSDRWW")):
        rows,wanted = scripted(seq)
        yield make("equivalence",f"reference-{i}",rows,wanted)
        for name,flags in modes:
            parsed,translated = transform(rows,wanted,flags)
            changed = "crlf" in flags
            yield make("equivalence",f"{i}-{name}",parsed,translated,
                       header=not changed,lf=b"\r\n" if changed else b"\n",tail=not changed)


def explain_diff(expected, actual):
    want,got = expected.splitlines(),actual.splitlines()
    for i,(a,b) in enumerate(zip(want,got)):
        if a != b:
            return f"receipt line {i+1}: expected {a[:120]!r}, got {b[:120]!r}"
    if len(want) != len(got):
        return f"expected {len(want)-1} data receipts, got {len(got)-1}"
    return "equal lines but incorrect output record termination"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host",type=Path,help="trusted local v1 parcel-host executable")
    parser.add_argument("--report",type=Path,help="optional JSON evidence output")
    a = parser.parse_args(argv)
    host = a.host.resolve(strict=True)
    corpus_digest = hashlib.sha256()
    categories = defaultdict(lambda: dict(streams=0,receipts=0,passed=0))
    errors: List[dict] = []
    before = hashlib.sha256(host.read_bytes()).hexdigest()
    families = (lexical_matrix,record_boundaries,semantic_edges,compositions,metamorphic)
    for generator in families:
        for case in generator():
            want = case.expected_output()
            field = categories[case.group]
            field["streams"] += 1
            field["receipts"] += len(case.want)
            corpus_digest.update(f"{case.group}/{case.name}:{len(case.payload)}:{len(want)}:".encode("ascii"))
            corpus_digest.update(case.payload)
            corpus_digest.update(want)
            why = None
            try:
                r = subprocess.run([str(host)],input=case.payload,capture_output=True,timeout=5)
                why = (f"exit status {r.returncode}: {r.stderr[:120]!r}" if r.returncode else
                       explain_diff(want,r.stdout) if r.stdout != want else
                       f"unexpected stderr: {r.stderr[:120]!r}" if r.stderr else None)
            except (OSError, subprocess.TimeoutExpired) as exc:
                why = type(exc).__name__
            if why:
                errors.append(dict(group=case.group,test=case.name,problem=why))
            else:
                field["passed"] += 1
    after = hashlib.sha256(host.read_bytes()).hexdigest()
    if before != after:
        errors.append(dict(group="identity",test="binary",problem="executable changed during verification"))
    report = dict(
        schema="parcel-host-contract-challenge/v1",
        scope="Independent local host run only; not the original seeded campaign, QNX guest, hardware or timing.",
        platform={"os":platform.system(),"machine":platform.machine(),"python":platform.python_version()},
        executable_sha256=before, inputs_and_expected_sha256=corpus_digest.hexdigest(),
        streams=sum(v["streams"] for v in categories.values()),
        expected_receipts=sum(v["receipts"] for v in categories.values()),
        passed_streams=sum(v["passed"] for v in categories.values()),
        categories=dict(categories), failure_count=len(errors), first_failures=errors[:20],
    )
    if a.report:
        a.report.write_text(json.dumps(report,sort_keys=True,indent=2)+"\n",encoding="utf-8")
    print(f'{report["passed_streams"]}/{report["streams"]} streams passed; '
          f'{report["expected_receipts"]} expected receipts; {len(errors)} failures.')
    for err in errors[:5]:
        print(f'{err["group"]}/{err["test"]}: {err["problem"]}',file=sys.stderr)
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
