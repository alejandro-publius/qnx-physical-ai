# Evidence episodes

Compare two copies of a Parcel Sentinel observation run by **what arrived**, not the folder name, timestamps, or aggregate verdict totals. An episode commits to the exact fixture and verdict bytes, optional expected decisions, run metadata, and an ordered index of per-row hashes. No robot or guest is started, and no network call, repository scan, or automatic file copy happens.

- **host-synthetic:** A local replay of synthetic observations. If you supply a revision, it is a claim, not proof of the build. An expected-decision CSV is optional; without one this checks integrity and identity alignment, not correctness.
- **qnx-capture:** In addition to all synthetic inputs and native replies, explicitly supply every file from the existing QNX 8 `target/capture-guest.sh` packet. Status must be PASS; identities and expected decisions must match in order; the receipt's three stored CSV CRCs, declared counts, named-service ready line, and timing summary must match. The binary CRC is **reported only**; the executable is not read or run. The scope remains `unsigned-synthetic-qnx-capture`, never a claim of platform attestation, certified safety, physical testing, or a hard real-time limit.

## From the repo root

Create a manifest from the checked-in **host example**. Choose a new manifest path, never an artifact path. Only the shell redirect writes the manifest.

```sh
python3 episode/episode.py create --root . --kind host-synthetic \
  --fixture native/example.csv --verdicts native/example.expected.csv > host-episode.json

python3 episode/episode.py verify --root . --manifest host-episode.json \
  --fixture native/example.csv --verdicts native/example.expected.csv
```

The role flags must be explicit on both commands. Paths, parent folder names, filesystem times, and file argument order are excluded from the ID. Identical bytes moved to a different path produce the same ID. The JSON and content ID are deterministic; the tool adds no wall-clock time or machine data.

To verify a **real packet after you have captured it on QNX**, run the verifier on a Unix host with Python 3.8+ (this example does not create QNX runtime receipts):

```sh
capture=/path/to/your/owned/run-001
set -- --root "$capture" --fixture input.csv --verdicts verdicts.csv \
  --expected expected.csv --receipt receipt.txt --status status.txt \
  --comparison comparison.txt --timings timings.csv --timing-summary timing-summary.txt \
  --server-stdout server.stdout --server-stderr server.stderr
python3 episode/episode.py create --kind qnx-capture "$@" > "$capture/episode.json"
python3 episode/episode.py verify --manifest episode.json "$@"
```

### Reading results

- Exit **0**: created canonical JSON or verified `status: "match"`.
- Exit **1**: validation/read/integrity error. For artifact mismatches, stdout is a JSON report with each affected role, hash and byte counts, and up to eight 1-based changed **record** positions, excluding the header. Other failures such as an invalid manifest or mismatched independent ID are on stderr. Exit **2** is CLI usage.
- Changes are positional, not an edit script: an insertion can shift many positions. A CRLF-only edit changes the raw SHA-256 but reports zero record content positions. No changed row content is echoed.
- Each JSON artifact entry stores ordinary SHA-256 over exact file bytes. Per-record digests hash `parcel-sentinel/record-v1`, a NUL separator, and the record bytes without CR/LF. The episode ID hashes `parcel-sentinel/episode-v1`, a NUL separator, and compact sorted-key ASCII JSON of the manifest **without** `episode_id`.
- Better tamper detection: retain the ID separately (for example, in reviewed release notes) and pass it as `--expect-id sha256:<64 lowercase hex characters>`. If someone can replace both the manifest and data, an unpinned local integrity check cannot tell who produced them. Even a pinned ID does not authenticate the original recorder or prove that QNX ran.

### Boundaries

Only explicitly provided root-relative regular files are opened. Descendant symlinks, parent traversal and non-regular files are rejected. Use an owned directory with stable, consented data; this is not a sandbox for a malicious filesystem. Packets are size-bounded: each CSV is at most 2 MiB, up to 10,000 records and 256 printable ASCII bytes per line; metadata files are 8 KiB, logs individually 64 KiB, and the manifest 4 MiB. Larger traces can be kept as separate useful episodes. Input is the headered, positive-ID observation protocol, including stale, skipped and wrong-epoch arrivals, not arbitrary CSV or malformed-packet fuzz corpora. Numeric timestamps in the packets are as reported, not hard real-time evidence.

```sh
python3 -B -m unittest discover -s episode -p 'test_*.py'
```

Tests cover deterministic replays, tampered/missing files, changed rows, wrong QNX packet claims, stale receipts, and scope/size checks. The temporary QNX-shaped cases are explicitly fabricated tests of the validator; they are not live captures and must not be presented as such.
