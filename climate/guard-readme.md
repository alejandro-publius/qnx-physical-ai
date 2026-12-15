# QNX Hub · SHT31 regression tests

Use a POSIX host, Make and a C11 compiler. The simulated I²C functions cannot reach a physical sensor. Compile only trusted source.

```sh
make check
make check SAMPLE=challenge.c
```

The first run checks the proposed repair. The second tries one faulty revision that ignores the high bit of the temperature CRC. A selection missing that case can pass both runs. In Hub, test the new edit and include its failure before exporting again. Then the faulty revision should fail at frame 1, bit 23. A full run catches this error on all 12 recorded payloads.

Run `make check SAMPLE=original.c` or `make check SAMPLE=pr4.c` for the original sample and Mohit242-bit’s CRC proposal. Under the four-test selection, the original matches zero cases and PR #4 matches the corrupted checksum case. Three cases exercise additional requirements proposed by Hub for a supervised application. Neither upstream version promises those requirements.

Run `make check SAMPLE=/absolute/path/to/your-sht3x.c` on another compatible revision of this sample. For a direct build, run `cc -std=c11 -O2 -ffp-contract=off -I. check.c -o check && ./check`. The program exits 1 for differences, 0 for a match and 2 for an unsupported float width. `make clean` removes its executable.

Each row in vectors.h contains the 44 input bytes and 56 expected bytes of one case from the verified QNX 8 x86_64 recording. The harness checks process status, attempts, reads, cleanup, printed values and the stopping point. It substitutes timing, signal handling and I/O. See selection.json for zero-based row numbers, digests, and the host revisions distinguished by each case. T, H, W and R mean a temperature bit flip, humidity bit flip, write failure and read failure. A dot is an intact payload. Control 1 and 2 fail startup. Control 4 fails cleanup.

These tests check the selected cases only. A new revision can still fail elsewhere. Run the full Hub scan before accepting a change. No person, platform or independent use is authenticated by this archive.
