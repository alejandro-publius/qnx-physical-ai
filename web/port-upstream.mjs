// External reports and packaging instructions are independent of Hub test results.
export const upstream = {
  sqlite: [
    {
      label: 'sqlite-utils 4.2.2 · QNX 8.0.5',
      url: 'https://github.com/qnx-ports/aports/pull/927',
      note: 'A contributor reports 1,592 passed and 16 skipped per CPU (x86_64 and AArch64). Two more test files were excluded. The SQLite engine version is unknown.',
    },
    {
      label: 'SQLite 3.50.0 · fuzz log',
      url: 'https://github.com/qnx-ports/build-files/blob/d53369eba6285dac445d7211694af0081fb15d14/ports/sqlite/test.result#L13-L18',
      note: 'QNX Ports logged 46,391 fuzz tests with zero errors. The 64-bit log omits the OS and CPU.',
    },
    {
      label: 'SQLite 3.51.0-r1 · recipe',
      url: 'https://github.com/qnx-ports/aports/blob/2e824ad63713f92cb6bcfc24a2f80cc398796694/core/sqlite/APKBUILD#L38',
      note: 'This recipe disables tests. Check the SQLite build installed on your target.',
    },
  ],
  zlib: [
    {
      label: 'zlib 1.3.1 · port tests',
      url: 'https://github.com/qnx-ports/build-files/blob/65868c7306a7e988d4397b490ffd65af5cc4c186/ports/zlib/README.md#L78-L92',
      note: 'QNX Ports reports all tests passed without a count or target. Repeat the example and minigzip checks on your system.',
    },
  ],
  curl: [
    {
      label: 'curl 8.15.0-r2 · recipe',
      url: 'https://github.com/qnx-ports/aports/blob/2e824ad63713f92cb6bcfc24a2f80cc398796694/core/curl/APKBUILD#L34-L40',
      note: 'The recipe calls the curl test suite. Check the build log for results on your target.',
    },
    {
      label: 'curl 8.23.0-r0 · exclusions',
      url: 'https://github.com/qnx-ports/aports/blob/d5cb5160d0bf58a361b57e8e3429867f90743491/core/curl/APKBUILD#L39-L46',
      note: 'This later recipe skips tests 762, 1140, 1173 and 2072. Check those cases separately.',
    },
  ],
  libpng: [
    {
      label: 'libpng 1.6.50-r2 · recipe',
      url: 'https://github.com/qnx-ports/aports/blob/2e824ad63713f92cb6bcfc24a2f80cc398796694/extra/libpng/APKBUILD#L46-L49',
      note: 'Packaging can continue after a test fails. Review the test log before relying on this build.',
    },
    {
      label: 'libpng 1.6.46 · port tests',
      url: 'https://github.com/qnx-ports/build-files/blob/194c686b6bdaf3cbbb2bdded5665b1192019d88f/ports/libpng/README.md#L94-L109',
      note: 'QNX Ports reports all tests passed for this earlier version. The report omits the count and target.',
    },
  ],
};
