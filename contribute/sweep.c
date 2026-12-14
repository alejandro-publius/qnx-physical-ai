/* Host-only I2C double. Every trial starts in a child of the pristine parent.
 * A client can have any static state. Only compile source you trust. */
#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
#include "rpi_i2c.h"

static const uint8_t reference[] = {
#include "expected.inc"
};
static struct {
    unsigned at, end, attempts, rejected, byte, cleans, late, first, actual;
    uint32_t hash;
    int cleanup;
} trial = {.hash = 2166136261u, .cleanup = 99};

int smbus_write_byte_data(unsigned bus, uint8_t addr, uint8_t reg, uint8_t value) {
    if (bus != 1 || addr != 0x27 || reg != 0 || trial.attempts >= 8000) _exit(80);
    unsigned i = trial.attempts++;
    if (!trial.first && (i >= sizeof reference || value != reference[i])) {
        trial.first = i + 1;
        trial.actual = value;
    }
    if (trial.cleans) ++trial.late;
    trial.hash = (trial.hash ^ value) * 16777619u;
    if (trial.attempts != trial.at) return I2C_SUCCESS;
    trial.rejected = trial.at;
    trial.byte = value;
    return I2C_ERROR_OPERATION_FAILED;
}
int smbus_cleanup(unsigned bus) {
    if (bus != 1) _exit(81);
    ++trial.cleans;
    trial.cleanup = trial.end ? I2C_ERROR_CLEANING_UP : I2C_SUCCESS;
    return trial.cleanup;
}
#define sleep(t) ((void)(t))
#define usleep(t) ((void)(t))
#define main contributed_main
#include "submitted.c"
#undef main
#undef sleep
#undef usleep

static int run_one(unsigned at, unsigned end) {
    pid_t pid = fork();
    if (pid < 0) return 1;
    if (pid == 0) {
        alarm(3);
        int out = dup(STDOUT_FILENO);
        if (out == -1 || !freopen("/dev/null", "w", stdout)) _exit(82);
        trial.at = at;
        trial.end = end;
        int rc = contributed_main();
        int written = dprintf(out,"%u %u %u %u %u %u %08x %u %d %u %d %u %u\n",
            at, end, trial.attempts, trial.rejected, trial.byte,
            trial.attempts - (trial.rejected != 0), trial.hash, trial.cleans,
            trial.cleanup, trial.late, rc, trial.first, trial.actual);
        _exit(written > 0 ? 0 : 83);
    }
    int status;
    if (waitpid(pid, &status, 0) != pid || !WIFEXITED(status) || WEXITSTATUS(status) != 0) {
        fprintf(stderr, "Could not capture write %u, cleanup %u\n", at, end);
        return 1;
    }
    return 0;
}
int main(int argc, char **argv) {
    if (argc > 2) return 2;
    unsigned first = 0, last = sizeof reference;
    if (argc == 2) first = last = (unsigned)strtoul(argv[1],NULL,10);
    if (last > sizeof reference) return 2;
    for (unsigned i = first; i <= last; ++i)
        if (run_one(i, 0) || run_one(i, 1)) return 1;
    return 0;
}
