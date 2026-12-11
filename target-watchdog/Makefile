CC ?= cc
CFLAGS ?= -O2
QCC ?= qcc
QNX_VARIANT ?= gcc_ntox86_64
NATIVE_DIR ?= ../native
DEADLINE_DIR ?= ../deadline
INCLUDES = -I"$(NATIVE_DIR)" -I"$(DEADLINE_DIR)"
DEPS = relay.h $(NATIVE_DIR)/observation.h $(NATIVE_DIR)/stream.h $(DEADLINE_DIR)/watchdog.h
SOURCES = relay.c $(NATIVE_DIR)/observation.c $(DEADLINE_DIR)/watchdog.c
WARN = -Wall -Wextra -Werror -Wpedantic

.PHONY: test qnx
test: build/relay-tests
	./build/relay-tests

build:
	mkdir -p build

build/relay-tests: tests.c $(SOURCES) $(DEPS) | build
	$(CC) -std=c11 $(WARN) $(CPPFLAGS) $(CFLAGS) $(INCLUDES) tests.c $(SOURCES) $(NATIVE_DIR)/stream.c $(LDFLAGS) -o $@

qnx: | build
	$(QCC) -V$(QNX_VARIANT) -std=gnu11 -Wall -Wextra $(CPPFLAGS) $(CFLAGS) $(INCLUDES) parcel_qnx_watchdog.c $(SOURCES) $(LDFLAGS) -o build/parcel-qnx-watchdog
