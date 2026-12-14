# QNX Hub receiver kit

Can the receiver show an old platform number for one update and still finish correctly? The harness checks the reply after **every** message. It runs offline with a C11 compiler. In the full Hub checkout, first run `node runtime/receiver/check.mjs --kit receiver.zip` and unpack the ZIP in a fresh directory. From the unpacked kit, try the following.

```sh
cc -std=c11 -O2 runner.c adapter.c -o probe
./probe > result.json
cc -std=c11 -O2 -DFAULT=2 runner.c adapter.c -o stale
./stale > stale.json
```

The first run should pass 2,139 cases. The second intentionally exits 1 with 341 failures. Open **Receiver tests** in QNX Hub or the portable review page and choose **Check my result** for either file. The page checks the suite digest and compares all 6,508 replies locally. In a full checkout you can also use `node runtime/receiver/check.mjs --verify path/to/result.json`.

## Test your implementation

Replace `adapter.c` on the compiler command line with your own source implementing these functions.

```c
void hub_reset(void);
unsigned hub_receive(unsigned generation, unsigned sequence, unsigned value);
```

Reset to an empty display at the start of each case. Accept the first message, then only messages with a higher generation or a higher sequence in the same generation. A duplicate revision must leave the display alone, even if its value changes. Generations and sequence numbers are in 1–999. Display values are in 0–99. Return the current display after every message. Keep stdout free for JSON. Exit 0 means all replies matched, 1 indicates a mismatch and 2 indicates an invalid reply or an output error.

## Keep a five-message regression

```sh
cc -std=c11 regression.c adapter.c -o regression
./regression
cc -std=c11 -DFAULT=2 regression.c adapter.c -o bad-regression
./bad-regression
```

The second executable should exit 1. The two cases are a minimum cover of the six injected faults plus the original station failure in this suite. Use the full suite to check a new implementation. A custom receiver can fail a case outside this pair.

## Scope and provenance

The first 255 cases preserve order across every nonempty subsequence of eight recorded messages. The next 1,884 cases enumerate lengths one through three over twelve selected inputs, with repetition. The counts include overlaps. The six deliberate faults cover decreasing values, stale updates, zero values, truncated generation or sequence fields and revision collisions. The reference calculation uses a pair of integers independently of the C adapter's packed key.

The kit exercises receiver logic in a single process. In the full Hub checkout, run `node runtime/receiver/platform.mjs` for a separate check of both station modes on host pipes, one fresh process per case. It does not measure IPC latency, scheduling or hardware. With a configured QNX SDP 8 environment, build for a compatible guest or board using `qcc -Vgcc_ntoaarch64le -std=c11 runner.c adapter.c -o probe` or the appropriate x86_64 compiler variant. Transfer and run on that target, keeping the JSON alongside the build log. A target label is self-reported. The included checksums detect file changes and cannot authenticate a target or author. No SDK, license or target image is included.
