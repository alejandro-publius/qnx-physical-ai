NATIVE_DIR ?= ../native
CC ?= cc
CFLAGS ?= -O2
WARN = -std=c11 -Wall -Wextra -Werror -Wpedantic
SOURCES = watchdog.c $(NATIVE_DIR)/observation.c
HEADERS = watchdog.h $(NATIVE_DIR)/observation.h

.PHONY: all test demo
all: build/deadline-replay

build:
	mkdir -p build

build/deadline-replay: watchdog_replay.c $(SOURCES) $(HEADERS) | build
	$(CC) $(CPPFLAGS) -I"$(NATIVE_DIR)" $(WARN) $(CFLAGS) $(SOURCES) watchdog_replay.c $(LDFLAGS) -o $@

build/watchdog-tests: tests.c $(SOURCES) $(HEADERS) | build
	$(CC) $(CPPFLAGS) -I"$(NATIVE_DIR)" $(WARN) $(CFLAGS) $(SOURCES) tests.c $(LDFLAGS) -o $@

test: build/watchdog-tests build/deadline-replay
	./build/watchdog-tests
	./build/deadline-replay 100 < demo.csv > build/demo.actual.csv
	diff -u demo.expected.csv build/demo.actual.csv

demo: build/deadline-replay
	./build/deadline-replay 100 < demo.csv
