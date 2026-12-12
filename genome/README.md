# Genome Lab codelab

This software exercise checks delivery of synthetic integer measurements. It uses [public chromosome lengths](REFERENCE.md) and no sequence or patient records. It provides no clinical interpretation.

From the repository root, run `npm start` and open [Genome Lab](http://127.0.0.1:4173/#genome). A host preview needs Node 22.14+, Bash and a C11 compiler.

1. **Run C relay** with Mixed faults, seed 42 and an 8 ms deadline. The sender delivers 384 packets. Eight duplicates hide eight losses, and eight checksums fail. Only 368 regions are valid. Select a region to inspect its position or open the trace.
2. **Retry missing** and rerun. All 384 regions are present, but 24 arrived late. The receiver keeps the original failures in its counters. The simulated delivery deadline is independent of the measured C round-trip latency.
3. Switch to **Clean stream**. All 384 regions should pass. Open Runs to return to any of the three configurations. Export a bedGraph track to see how missing intervals are omitted.
4. **Match relay.c** to inspect system calls and build system checks. **Install workflow** exports the entire experiment with its own manual GitHub Actions workflow. Review and commit both hidden folders together.

## Repeat from the command line

```bash
dir=$(mktemp -d)
node genome/cli.mjs run mixed host 42 8 > "$dir/missing.json" || test "$?" -eq 1
node genome/cli.mjs run mixed host 42 8 --repair > "$dir/recovered.json" || test "$?" -eq 1
node genome/cli.mjs run clean host 42 8 > "$dir/clean.json"
node genome/cli.mjs verify "$dir/clean.json"
```

Exit codes are 0 for a pass, 1 for a valid report that misses the policy and 2 for an error. The verifier replays the synthetic input, checks source and stream hashes and validates counter totals. It cannot authenticate a machine or attest the timings.

For QNX, follow the [prepared runner guide](../docs/runner.md) and replace `host` with `x86_64` or `aarch64le`. The guest also needs `dd`. The native receiver uses QNX message passing. Only the POSIX implementation has been executed here. The QNX build and dispatch tests use simulated tools.
