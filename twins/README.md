# Check an exported twin replay in C

Export the CSV from the instrument viewer and save it as `trace.csv`. From the
project root, compile the checker in a temporary directory and feed it the file.

```sh
work=$(mktemp -d)
cc -std=c11 -pedantic -Wall -Wextra -Werror twins/receiver.c -o "$work/receiver"
"$work/receiver" < trace.csv
```

The checker uses the first data row to select the instrument, scenario and
seed. It rebuilds the synthetic stream, checks source and frame order, and
compares every cell against the expected export. It accepts LF and CRLF.
Reformatted spreadsheets, sorted rows and hand-edited descriptions may fail
this exact comparison. An empty value represents a missing or withheld update.

Exit 0 with `"verdict":"match"` means the file agrees with the simulator.
For example, a monitor incident contains 12 readings with the right number
from the wrong source. The receiver accepts 108 updates and withholds 12.
Exit 1 returns `"verdict":"reject"` and the first failing line, counting the
header as line 1.

Run `node --test tests/twins-native.test.mjs` to compare four instruments,
three scenarios and three seeds. The tests compile a temporary host binary.

This offline comparison checks synthetic replay consistency only. It cannot
authenticate the file, verify real measurements or establish that QNX ran
on a particular device.

For recorded board logs and chip captures, see the [public recording checks](bench/README.md).
