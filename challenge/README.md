# Independent parcel host contract challenge

This runs the existing local C **observation advisory** executable as a black box. It is separate from the 200-seed campaign and does not import the original Python evaluator or run QNX, physical hardware, or timing tests.

```sh
python3 challenge/invariants.py /path/to/native/build/parcel-host \
  --report /tmp/parcel-host-contract.json
```

Python 3.8+ standard library only. Run against a trusted, compiled local binary. An exact output match includes the reported identity, decision, reason, and one receipt per input record. A failure yields the failing group and case name and a nonzero exit code. The optional JSON includes the executable SHA-256, ordered case-and-expected-output SHA-256, and group-level totals.

## What this checks

- **Wire grammar:** Tick/epoch/sequence are positive, distance is nonnegative, and values stay within signed 32-bit bounds and ten ASCII digits. Signs, exponents, quotes, extra fields, unsupported whitespace, and nonzero markers are not silently normalized.
- **Record boundaries:** Normal LF/CRLF encodings, optional exact header, no final newline, an explicit blank line, internal carriage returns, and a corrupt or long record followed by valid observations. Long malformed lines are checked around the parser's declared 191-byte record boundary; they must produce one HOLD, not desynchronize later records.
- **Committed identity:** A malformed, replayed, or future-epoch row with a high tick cannot consume a fresh row. In contrast, a valid restart commits its tick and anchors its new epoch's sequence. Tick and sequence cannot wrap at the maximum. Compare an exact 300 mm clearance with the one-unit neighbor on either side.
- **Transition composition:** Exhaust all 1,000 ordered three-event compositions over ten authored symbols, with a fixed clear prefix after restart and two prescribed fresh clear observations at the end. Classify from the authored recent witnesses, not a second parser or the candidate's own output. These are targeted finite cases, not fuzzing or a proof.
- **Equivalent representations:** Apply a strictly increasing tick transform, reanchor a restarted epoch's sequence, replace distances on the same side of the threshold, add legal zero-padding, and use headerless CRLF with EOF. The expected receipt identities transform with the input. Verdicts and reasons stay identical.

[The checked v1 host result](v1-host.json) is one run on Apple Silicon macOS against the first-cut executable. Cases and expected outputs are deterministic; an executable rebuilt elsewhere may have a different binary hash. These checks measure contract conformance on authored inputs, not safety, field failure rates, or QNX execution.
