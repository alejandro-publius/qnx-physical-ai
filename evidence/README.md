# Host evidence only

These are outputs from the project’s executable compiled and run on Apple Silicon macOS. No QNX build, guest run, hardware timing, or safety result is represented by these files.

`sh integration/host-evidence.sh` rebuilds the host executable and regenerates both JSON reports; the fresh binary digest may differ by host and toolchain. The deterministic test corpus digest should agree at the same source revision.

- 200 seeds and 20,587 scored observations over 21 scenario families (20 challenges and one quiet control). Cases are authored with the intended policy and are not field observations or a blind safety evaluation.
- Our simple distance-only baseline accepted 6,400 of 9,200 HOLD-required observations; the original C policy accepted 0 of 9,200.
- The C policy also passed all 11,387 CONTINUE-permitted rows, including 4,200 correct second-reading recoveries, so permanently refusing input would fail.
- The native adapter and QNX Guest capture procedure are present as source only. Do not infer execution on QNX until a real guest report exists.
- In addition, five separately authored simulator fixtures totaling 120 observations matched the reference; they are not included in the campaign totals.
