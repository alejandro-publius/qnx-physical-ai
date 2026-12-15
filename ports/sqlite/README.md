# SQLite device event log

An event header arrives before its humidity sample. If the sample is missing, the probe inserts SQL `NULL` and SQLite rejects the reading. With separate writes, the event has already committed. Wrapping both inserts in one transaction lets the caller roll back the header too.

## Run on a host

From this directory, use the host C compiler, SQLite 3 headers and matching library.

```sh
cc -std=c11 -O2 -Wall -Wextra -Werror probe.c -lsqlite3 -o /tmp/sqlite-probe
/tmp/sqlite-probe
```

The first line identifies the linked SQLite version. Each case checks the actual SQLite result, verifies that the transaction has ended and queries the stored rows. An unexpected result exits nonzero.

| Case | Expected SQLite result | Events | Readings | Orphans | Complete |
| --- | --- | ---: | ---: | ---: | ---: |
| baseline | SQLITE_CONSTRAINT_NOTNULL | 1 | 0 | 1 | 0 |
| rollback | SQLITE_CONSTRAINT_NOTNULL | 0 | 0 | 0 | 0 |
| retry | SQLITE_OK | 1 | 1 | 0 | 1 |
| redelivery | SQLITE_CONSTRAINT_PRIMARYKEY | 1 | 1 | 0 | 1 |

The baseline uses its own in-memory database. The next three cases share a fresh one. An orphan is an event without a reading. A complete record joins event 42 to its expected 57% humidity sample. Sending the same event again hits the event ID primary key and leaves the existing pair intact.

## Try a QNX target

In a configured QNX SDP environment, select the target compiler variant and provide a matching SQLite build. For example, with `QCC_VARIANT` set to that variant and `SQLITE_PREFIX` pointing to the target headers and libraries, build with

```sh
qcc -V"$QCC_VARIANT" -std=c11 -O2 -Wall -Wextra -Werror \
  -I"$SQLITE_PREFIX/include" probe.c -L"$SQLITE_PREFIX/lib" -lsqlite3 -o sqlite-probe
```

Run the binary on the matching target with its SQLite runtime if linked dynamically. Record the target, SDP and output separately from host results. This example exercises SQL statement failure in memory. It does not test power-loss durability.

## Recorded results

All 4 cases matched on QNX 8.0.0 x86_64 in QEMU (SQLite 3.50.4) and on macOS ARM64 (SQLite 3.43.2). The probe reported these runtime versions. The result covers this application test on these two systems. The downloadable test kit includes both text reports.
