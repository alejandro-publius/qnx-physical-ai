#!/bin/sh
# Optional host-only conformance slice: absence and episode integrity.
set -eu
cd "$(dirname "$0")/.."
make -C deadline test
python3 -B -m unittest discover -s episode -p 'test_*.py'
make -C native
python3 -B challenge/invariants.py native/build/parcel-host
make -C target-watchdog test
