#!/bin/sh
# Compare recorded output to the authored fixture and its independent golden decisions.
# This interface test alone makes no claim about the platform on which output was captured.
set -eu
export LC_ALL=C
if [ "$#" -ne 3 ]; then
    printf '%s\n' 'Usage: sh verify-verdicts.sh FIXTURE.csv EXPECTED.csv ACTUAL.csv' >&2
    exit 64
fi
for f do [ -f "$f" ] && [ -r "$f" ] || { printf '%s\n' "Unreadable: $f" >&2; exit 66; }; done
# Pass the stage as an awk assignment between files. FNR==NR alone breaks on an empty first file.
awk -F, '
function fail(s) { print "verification failed: " s; invalid=1; exit 1 }
function ident() { return $1 "," $2 "," $3 }
function valid_id() { return $1 ~ /^[1-9][0-9]*$/ && $2 ~ /^[1-9][0-9]*$/ && $3 ~ /^[1-9][0-9]*$/ }
{ sub(/\r$/, "", $0) }
FNR == 1 {
  if ((stage == "fixture" && $0 != "tick,epoch,seq,kind,value") ||
      (stage == "expect" && $0 != "tick,epoch,seq,verdict") ||
      (stage == "actual" && $0 != "tick,epoch,seq,verdict,reason")) fail("invalid " stage " header")
  next
}
!valid_id() { fail(stage " row " FNR ": invalid observation identity") }
stage == "fixture" {
  if (NF != 5 || $5 !~ /^[0-9]+$/ || (($4 != "sample") && (($4 != "restart" && $4 != "gap") || $5 != 0))) fail("invalid fixture row " FNR)
  id[++f] = ident(); next
}
stage == "expect" {
  e++; if (NF != 4 || e > f || id[e] != ident() || ($4 != "HOLD" && $4 != "CONTINUE")) fail("invalid expectation at row " FNR)
  decision[e]=$4; seen[$4]++; next
}
stage == "actual" {
  a++; if (NF != 5 || $5 == "" || a > e || ident() != id[a]) fail("unexpected output or identity at row " FNR)
  if ($4 != decision[a]) fail(id[a] ": expected " decision[a] ", got " $4)
}
END {
  if (invalid) exit 1
  if (!f || f != e || e != a || !seen["HOLD"] || !seen["CONTINUE"]) { print "verification failed: incomplete replay, missing decisions, or empty input"; exit 1 }
  print a " observations matched (" seen["HOLD"] " HOLD, " seen["CONTINUE"] " CONTINUE)"
}
' stage=fixture "$1" stage=expect "$2" stage=actual "$3"
