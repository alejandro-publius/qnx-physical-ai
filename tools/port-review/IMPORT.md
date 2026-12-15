# Verify the saved port observations

Use Node.js 22.14 or newer from the Hub root. The verifier reads archived files as data. It never invokes a build, executes a recipe, runs a test on QNX, or writes to disk.

## Verify local copies

```sh
node tools/port-review/import.mjs /path/to/upstream
```

Place the two repository snapshots under the supplied directory using these names. A subset containing the 25 files in [observations.json](observations.json) is sufficient. Preserve the original bytes, including line endings and final newlines. Use regular files and directories without symlinks. Each file must be at most 2 MiB.

| Directory | Pinned source |
| --- | --- |
| `porter/` | [thegoodengineers/qnx-porter at 8e3ba57](https://github.com/thegoodengineers/qnx-porter/tree/8e3ba5784faf392b9f3e978c79a5d07512dad7fb) |
| `pilot/` | [HyunsikParker/portpilot at 9cd300a](https://github.com/HyunsikParker/portpilot/tree/9cd300a15c7e2624b55af4748982378f6f360bc9) |

For example, the CSV belongs at `/path/to/upstream/porter/results/ports.csv`. Only the pinned paths are read. Local verification never uses the network.

## Verify from GitHub

```sh
node tools/port-review/import.mjs --fetch
```

This flag requests the same 25 files from `https://raw.githubusercontent.com` at the two full commit IDs. Redirects are rejected. Each request has a 30-second timeout. No checkout or cache is created. If access fails, use local copies.

## Interpret the result

Exit 0 prints aggregate JSON. A nonzero exit means the inputs or observations could not be verified. Run with `--help` for the command syntax.

The verifier pins the source revisions and the sorted path and SHA-256 pairs separately from the observations. It checks every file hash before parsing. It matches each recipe to an x86_64 CSV row by library and exact release tag. It checks Porter totals against both the log footer and CSV. It reads PortPilot’s selected run for each library and checks the start, end, block sizes and unique names throughout that run. Two results start after unfinished `PPLOG` text on the same line.

The comparison uses case-sensitive test names within each library and one-based physical line numbers. Missing observations use `null` and line 0. It compares all names, versions, run IDs, statuses and line numbers regardless of row order. Duplicate and extra rows fail verification.

| Scope | Expected result |
| --- | --- |
| Sample | 9 release tags, 422 shared names, 1 PortPilot-only name, 0 Porter-only names |
| Porter | 400 PASS, 22 FAIL |
| PortPilot | 390 PASS, 25 FAIL, 8 TIMEOUT |
| Shared names | 389 pass in both, 11 pass in one, 22 pass in neither |

These counts describe archived test records. Matching release tags and names cannot establish equivalent builds, test contents or runtime conditions. A timeout remains a separate recorded status. No new target execution is implied.

## Test the verifier offline

```sh
node --test tools/port-review/import.test.mjs
```

The tests use synthetic logs, saved observations and a mocked network response. They require no upstream checkout or network access.
