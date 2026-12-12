# Two hosts, one bundle

These are recorded POSIX runs. Neither host was running QNX. Both executed the same probe code and recipe, with the same digest. Different CPU architectures, operating systems, virtualization, clock resolution and load make this an inappropriate speed comparison.

| Environment | Recipe | Samples | Outcome | Source |
| --- | --- | ---: | --- | --- |
| macOS arm64 | POSIX baseline | 500 per probe | 4 passed | [Local preview](macos-arm64.json) |
| Ubuntu x86_64 | POSIX baseline | 500 per probe | 4 passed | [GitHub Actions run](https://github.com/alejandro-publius/qnx-physical-ai/actions/runs/48914383557) · [JSON](ubuntu-x86_64.json) |
| macOS arm64 | Pipe timing drill | 500 | Token correct, p99 over limit | [Report](pipe-failure.json) · [recipe](pipe-recipe.json) |

In the Ubuntu report, the shared-memory p99 was 38 ns while its maximum was 20,301 ns. A percentile can hide isolated outliers. In the deliberate failure, the pipe p99 of 667 ns exceeded a 1 ns example limit. The validator accepts the calculation and returns a failing verdict.

## Verify these records

The pinned Hub revision is [a5d2ff9](https://github.com/alejandro-publius/qnx-physical-ai/commit/a5d2ff9b7c908be2d564b95c6215ba84cfd53b29). From a checkout with the same compiler and runtime, run

```sh
node hub.mjs verify docs/evidence/macos-arm64.json
node hub.mjs verify docs/evidence/ubuntu-x86_64.json
node hub.mjs verify docs/evidence/pipe-failure.json docs/evidence/pipe-recipe.json || test "$?" -eq 1
```

The first two report `consistent: true` and `passed: true`. The third reports `consistent: true` and `passed: false`. These checks validate internal consistency and bundle identity. A trusted execution environment is still needed to establish where an arbitrary report originated.

To repeat the experiment, run `node hub.mjs run posix-baseline@1.0.0` or use the manual workflow on a prepared host. Expect fresh timestamps and measurements.
