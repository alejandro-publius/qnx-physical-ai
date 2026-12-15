# Check the seven-program recording

The [combined patch](../climate/all-seven.patch) passed both cleanup cases for all seven applications on a Mac arm64 host and in a two-CPU QNX 8.0.0 x86_64 guest. All 14 application observations agree. Four additional LCD rows in the guest reproduce the known failure and its repair.

Run either command from the Hub checkout with Node.js 22.14+ and Git. Both work offline without a C compiler, QNX SDK or VM.

```sh
node scripts/verify-combined.mjs
node scripts/verify-combined.mjs --json
```

A successful check exits 0. The JSON output lists SHA-256 digests for the source tree, boot plan, observer, input manifest, build list, serial block and both checkout records. Any verification error exits nonzero.

## What the verifier checks

1. Reconstruct the 11 sample files from the [pinned QNX revision](../twins/bench/i2c/pins.json) in a temporary directory. Apply the exact patch with Git and compare the SHT3x source byte for byte with [bounded.c](../climate/bounded.c).
2. Recreate the guest stage with the recorded boot ID. Check all 36 generated files against the [original input hashes](../climate/verified/seven-inputs.sha256). Bind the observer to the source hashes, boot plan, target, kernel, compiler and CPU count.
3. Check the [host record](../climate/verified/seven-host.json) and the [QNX record](../climate/verified/seven-qnx.json) against the reconstructed sources and pinned recording hashes. Verify the 14 build entries, serial markers, guest identity and row order. Six applications and both LCD controls also match executable hashes from the earlier sweep. The repaired LCD control and LCD application share a binary hash. This boot covers the updated SHT3x client directly.
4. Recalculate each verdict from the observations. A clean close must succeed. On a failed close, the library must return `-4` and the caller must exit `1`. Each case must release the lock, discard the descriptor and allow the probe to read byte `73` from the restarted service. The deliberately faulty LCD control hides the close failure. Its repaired counterpart reports it.

## Scope

The guest used a virtual I²C service. This run tests cleanup and follow-up access. The SHT3x application sees one rejected frame here. The separate [sensor checks](../climate/README.md) cover repeated frame failures and the retry limit.

The compact QNX record contains the build hash list and the measured serial block. Offline verification checks their consistency and detects changes to the archived files. It cannot authenticate the operator, establish hardware behavior or rebuild the guest binaries from their hashes.

For a new run, follow the [checkout instructions](../twins/bench/i2c/checkout/README.md) and use `node scripts/check-sensor-stack.mjs qnx NEW_DIR` with a configured guest runner. Then use `node scripts/verify-seven.mjs NEW_DIR` to check the original stage and console log. Keep that working directory private.
