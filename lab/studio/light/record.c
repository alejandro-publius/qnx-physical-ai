/* Exercise the pinned BH1750 sample with a deterministic, two-byte virtual bus. */
#define _POSIX_C_SOURCE 200809L
#include <signal.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "rpi_i2c.h"

static int capture(const char *format, ...);
static void tick(unsigned micros);

/* One or two virtual waits stop the loop. Leave host signal handlers alone. */
#define sigaction(sig, action, old) ((void)(action))
#define usleep tick
#define printf capture
#define main upstream_main
#include "sample.c"
#undef main
#undef printf
#undef usleep
#undef sigaction

enum fault { CLEAN, SWAP, STALE, FAIL_READ, FAIL_WRITE, ALLOC_READ, ALLOC_WRITE, FAIL_OPEN };
static struct {
    enum fault fault;
    int status;
    unsigned count, previous, cycles;
    unsigned writes, reads, waits, cleanups;
    unsigned words[2], delivered;
    char lines[3][48];
    unsigned messages;
} run;

static void check(int valid) {
    if (!valid) {
        fputs("BH1750 bus or conversion invariant failed\n", stderr);
        exit(2);
    }
}

static int capture(const char *format, ...) {
    check(run.messages < 3);
    char *line = run.lines[run.messages++];
    va_list args;
    va_start(args, format);
    int n = vsnprintf(line, sizeof run.lines[0], format, args);
    va_end(args);
    check(n > 0 && (size_t)n < sizeof run.lines[0] && line[n - 1] == '\n');
    line[n - 1] = '\0';
    check(strspn(line, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 :") ==
          (size_t)n - 1);
    return n;
}

int smbus_write_byte(unsigned bus, uint8_t address, uint8_t value) {
    check(bus == 1 && address == 0x23 && value == 0x10);
    check(++run.writes == 1 && run.reads == 0);
    if (run.fault == FAIL_OPEN) run.status = I2C_ERROR_NOT_CONNECTED;
    if (run.fault == ALLOC_WRITE) run.status = I2C_ERROR_ALLOC_FAILED;
    if (run.fault == FAIL_WRITE) run.status = I2C_ERROR_OPERATION_FAILED;
    return run.status;
}

int smbus_read_block(unsigned bus, uint8_t address, uint8_t *bytes, uint8_t size) {
    check(bus == 1 && address == 0x23 && bytes && size == 2);
    check(!run.cleanups && !run.status && run.reads < 2);
    check(!run.cycles || (run.writes == 1 && run.reads == run.waits));
    ++run.reads;
    int last = run.reads == run.cycles;
    if (last && run.fault == FAIL_READ) run.status = I2C_ERROR_OPERATION_FAILED;
    if (last && run.fault == ALLOC_READ) run.status = I2C_ERROR_ALLOC_FAILED;
    if (run.status) return run.status;
    unsigned word = (run.cycles && !last) || run.fault == STALE ? run.previous : run.count;
    bytes[0] = (uint8_t)(run.fault == SWAP ? word : word / 256);
    bytes[1] = (uint8_t)(run.fault == SWAP ? word / 256 : word);
    run.words[run.delivered++] = 256u * bytes[0] + bytes[1];
    return I2C_SUCCESS;
}

static void tick(unsigned micros) {
    check(micros == 200000 && run.waits < run.cycles && run.delivered == run.waits + 1);
    if (++run.waits == run.cycles) running = false;
}

int smbus_cleanup(unsigned bus) {
    /* Only an acquired bus can be closed. Count calls on both versions. */
    check(bus == 1 && run.writes == 1 && !run.cleanups);
    check(run.status != I2C_ERROR_NOT_CONNECTED && (run.status || run.waits == run.cycles));
    ++run.cleanups;
    return I2C_SUCCESS;
}

/* Compare both byte orders with integer arithmetic independent of C's / 1.2. */
static void sweep(void) {
    unsigned pairs = 0, exact = 0, zeros = 0, changed = 0, dark = 0;
    int last = -1;
    for (unsigned n = 0; n < 65536; ++n) {
        run.count = n;
        run.reads = run.delivered = 0;
        run.fault = CLEAN;
        int normal = i2c_read_lux();
        run.fault = SWAP;
        int swapped = i2c_read_lux();
        unsigned reversed = (n % 256) * 256 + n / 256;
        check(run.delivered == 2 && run.words[0] == n && run.words[1] == reversed);
        check(normal == (int)(n * 5 / 6) && swapped == (int)(reversed * 5 / 6));
        check(normal >= last && normal <= last + 1);
        last = normal;
        ++pairs;
        exact += (unsigned)normal * 6 == n * 5;
        zeros += normal == 0;
        changed += normal != swapped;
        dark += normal != 0 && swapped == 0;
    }
    printf("{\"sweep\":{\"pairs\":%u,\"exact\":%u,\"zeros\":%u,\"maxLux\":%d,"
           "\"changedBySwap\":%u,\"swapToZero\":%u},\"runs\":[",
           pairs, exact, zeros, last, changed, dark);
}

static void program(const char *name, enum fault fault, unsigned count, unsigned cycles) {
    memset(&run, 0, sizeof run);
    run.fault = fault;
    run.count = count;
    run.previous = 0;
    run.cycles = cycles;
    running = true;
    int result = upstream_main();
    int write_failed = fault == FAIL_WRITE || fault == ALLOC_WRITE || fault == FAIL_OPEN;
    int read_failed = fault == FAIL_READ || fault == ALLOC_READ;
    int failed = read_failed || write_failed;
    check(result == -failed && run.writes == 1 && (failed || run.cleanups == 1));
    check(run.reads == (write_failed ? 0 : cycles));
    check(run.waits == run.delivered && run.delivered == run.reads - read_failed);
    printf("{\"case\":\"%s\",\"words\":[", name);
    for (unsigned i = 0; i < run.delivered; ++i)
        printf("%s%u", i ? "," : "", run.words[i]);
    printf("],\"output\":[");
    for (unsigned i = 0; i < run.messages; ++i)
        printf("%s\"%s\"", i ? "," : "", run.lines[i]);
    printf("],\"writes\":%u,\"reads\":%u,\"waits\":%u,\"cleanups\":%u,\"result\":%d}",
           run.writes, run.reads, run.waits, run.cleanups, result);
}

int main(void) {
    sweep();
    program("clean", CLEAN, 256, 1);
    putchar(',');
    program("swap", SWAP, 256, 1);
    putchar(',');
    program("dark", CLEAN, 0, 1);
    putchar(',');
    program("fraction", CLEAN, 1, 1);
    putchar(',');
    program("stale", STALE, 256, 2);
    putchar(',');
    program("write", FAIL_WRITE, 256, 1);
    putchar(',');
    program("read", FAIL_READ, 256, 1);
    putchar(',');
    program("later", FAIL_READ, 256, 2);
    putchar(',');
    program("alloc-write", ALLOC_WRITE, 256, 1);
    putchar(',');
    program("alloc-read", ALLOC_READ, 256, 1);
    putchar(',');
    program("open", FAIL_OPEN, 256, 1);
    puts("]}");
    return ferror(stdout) ? 2 : 0;
}
