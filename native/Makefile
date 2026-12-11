CC ?= cc
CFLAGS ?= -O2
COMMON_FLAGS = -std=c11 -Wall -Wextra -Werror -Wpedantic
QCC ?= qcc
QNX_VARIANT ?= gcc_ntox86_64
PORTABLE = observation.c stream.c
HEADERS = observation.h stream.h

.PHONY: all native-host test qnx
all: native-host

build:
	mkdir -p build

native-host: build/parcel-host
build/parcel-host: parcel_host.c $(PORTABLE) $(HEADERS) | build
	$(CC) $(CPPFLAGS) $(COMMON_FLAGS) $(CFLAGS) $(PORTABLE) parcel_host.c $(LDFLAGS) -o $@

build/policy-tests: tests.c $(PORTABLE) $(HEADERS) | build
	$(CC) $(CPPFLAGS) $(COMMON_FLAGS) $(CFLAGS) $(PORTABLE) tests.c $(LDFLAGS) -o $@

test: build/policy-tests build/parcel-host
	./build/policy-tests
	./build/parcel-host < example.csv | diff -u example.expected.csv -

# The variant is evaluated on every QNX build; avoid reusing a binary of a different CPU.
qnx: | build
	$(QCC) -V$(QNX_VARIANT) $(CPPFLAGS) -std=gnu11 -Wall -Wextra -O2 $(PORTABLE) parcel_qnx.c $(LDFLAGS) -o build/parcel-qnx
