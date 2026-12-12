# Check a disconnected QNX guest or board

Build three small programs on a workstation and carry one directory to the target. Run `sh run.sh` there. Bring back only the `results` directory. The verifier reads those files as data and never launches a returned program. No SSH connection, package install or Hub checkout is needed in the lab.

## Choose a kit

| Target | Build workstation | Where to run | Probe recipe |
| --- | --- | --- | --- |
| `host` | Linux or macOS with C11 `cc` | The same host | `posix-baseline@1.0.0`, 500 samples per probe |
| `x86_64` | Linux with licensed QNX SDP 8, `qcc -Vgcc_ntox86_64` | QNX OS 8 x86-64 | `board-bringup@1.0.0`, 200 samples per probe |
| `aarch64le` | Linux with licensed QNX SDP 8, `qcc -Vgcc_ntoaarch64le` | QNX OS 8 ARM64 | `board-bringup@1.0.0`, 200 samples per probe |

Use Node.js 22.14 or newer on the workstation. The source ZIP includes the build script, C sources, replay case, recipe, verifier, documentation and a SHA-256 manifest. It contains no SDK, QNX image, license credentials, keys, binaries or measurements. A host pass provides no evidence of QNX execution.

## 1. Create or receive the ZIP

From a reviewed Hub checkout, choose one target. Use `target=host` to rehearse all steps locally. Use a private work directory outside the checkout.

```sh
target=x86_64
lab=$(mktemp -d)
node scripts/field-kit.mjs "$target" "$lab/field.zip" > "$lab/source.json"
cat "$lab/source.json"
```

Keep `zipSha256` with the Hub revision. Send the ZIP and communicate that digest independently. If you received an archive, set `lab` to a private directory containing `field.zip`, set `target` and assign the trusted digest to `zip`. When using your own ZIP you can read it directly from the record.

```sh
zip=$(node -p 'require(process.argv[1]).zipSha256' "$lab/source.json")
```

## 2. Verify before unpacking and building

On the workstation, compare the ZIP bytes against the trusted digest **before** running any included script. On macOS substitute `shasum -a 256 -c -` for `sha256sum -c -`.

```sh
printf '%s  %s\n' "$zip" "$lab/field.zip" | sha256sum -c - &&
  mkdir "$lab/kit" &&
  unzip -q "$lab/field.zip" -d "$lab/kit" &&
  cd "$lab/kit" &&
  node scripts/field-kit.mjs check "$target" "$zip"
```

Continue only if every command succeeds. For a native build, source the licensed environment in Bash. Adjust the installation path if needed. Skip this step for `host`.

```bash
source "$HOME/qnx800/qnxsdp-env.sh"
```

Build in a new directory. The build repeats the integrity check, compiles a private copy of the checked sources and never runs a cross-compiled program. Native builds require QNX 8 headers and a matching 64-bit little-endian ELF machine type.

```sh
node scripts/field-kit.mjs build "$target" "$lab/prepared" "$zip" > "$lab/build.json"
cat "$lab/build.json"
```

Keep the trusted `buildSha256` on the workstation. It covers the three executables, the input stream and the launch script, which identifies the ZIP. Use an approved transfer method to copy the entire `prepared` directory, preserving permissions. Keep it private and use an executable, writable filesystem that supports subdirectories. Keep license material on the workstation and follow the licensing terms for your lab.

## 3. Capture on the target

Use an ordinary account. The target needs POSIX `sh`, `uname`, `mkdir` and one of `sha256sum`, `shasum -a 256` or `openssl dgst -sha256 -r`. On QNX, check the image for pipe and shared-memory support and permission to use private channels. No compiler or Node.js is needed there. From inside the copied directory, run the following command. For a host rehearsal run it in a subshell with `(cd "$lab/prepared" && sh run.sh)`.

```sh
sh run.sh
```

The script checks the OS, release, [processor](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/u/uname-target.html) and input hashes before executing the programs. Record the displayed `resultsSha256` separately at the console. A successful capture means the files are ready for verification. On error, retain the diagnostics and repeat with a fresh copy. The script refuses to overwrite an earlier `results` directory.

## 4. Verify the returned data offline

Copy just `results` to `$lab/results` on the workstation. For a host rehearsal you can use `cp -R "$lab/prepared/results" "$lab/results"`. From the original trusted unpacked kit or the same Hub revision, set `results` to the 64-character digest recorded at the console.

```sh
build=$(node -p 'require(process.argv[1]).buildSha256' "$lab/build.json")
node scripts/field-kit.mjs verify "$target" "$lab/results" "$build" "$results"
```

| Verifier exit | Meaning |
| --- | --- |
| 0 | All probes passed and both replay pairs behaved as expected. |
| 1 | Complete measurements show a failed probe or unexpected display behavior. Inspect the JSON report. |
| 2 | Setup error, mismatched digest, invalid or incomplete data. Check stderr and the original records. |

The verifier requires the recorded build digest. Omitting the optional last argument checks internal consistency without checking the independent results digest. Keep the report outside the returned directory. Even matching hashes cannot authenticate a machine, its clock or its observations. Review the transfer and operator records before relying on measurements.

The portable probes measure clock, mutex, pipe and shared mappings. QNX also exercises private-channel message/reply and pulse delivery. The report shows median, p99 and maximum nanoseconds per probe without performance limits. Each replay sends eight updates to each of two receivers in both modes. Host receivers use POSIX pipes. QNX receivers use MsgSend, MsgReceive and MsgReply. The legacy control must show `7,8,10,12,9,13,13,14` with the first error at event 5. The fixed receiver must hold 12 there and match the oracle at every event. Both should advance to 13 at event 6.
