/* Offline unit tests for the I2C library's descriptor helpers. No bus I/O.
 * Model lock ownership with a counter. A failing test cannot block a thread.
 * Compile this file with the generated include from compare.mjs. */
#include <assert.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>

static int opens, closes, open_fails, close_fails, depth;
static int fake_open(const char *name, int mode) {
    assert(depth == 1 && !strcmp(name, "/dev/i2c1") && mode == O_RDWR);
    ++opens;
    return open_fails ? -1 : 40 + opens;
}
static int fake_close(int fd) {
    assert(depth == 1 && fd == 40 + opens);
    ++closes;
    return close_fails ? -1 : 0;
}

#define open fake_open
#define close fake_close
#define perror(label) ((void)0)
#define EOK 0
#define pthread_mutex_t int
#define PTHREAD_MUTEX_INITIALIZER 0
#define pthread_mutex_lock(p) do { assert(*(p) == 0); *(p) = ++depth; } while (0)
#define pthread_mutex_unlock(p) do { assert(*(p) == 1); *(p) = --depth; } while (0)
#include "helpers.inc"

int main(void) {
    /* Control: cleaning an unopened bus and closing an open one twice. */
    assert(smbus_cleanup(1) == I2C_SUCCESS && !depth && !closes);
    assert(open_smbus_fd(1) == I2C_SUCCESS && !depth);
    assert(open_smbus_fd(1) == I2C_SUCCESS && opens == 1);
    assert(smbus_cleanup(1) == I2C_SUCCESS && !depth && closes == 1);
    assert(smbus_cleanup(1) == I2C_SUCCESS && !depth && closes == 1);

    open_fails = 1;
    assert(open_smbus_fd(1) == I2C_ERROR_NOT_CONNECTED);
    int open_balanced = !depth;
    /* Reset the test double only to run the close test independently. */
    smbus_fd_mutex = depth = 0;
    open_fails = 0;
    assert(open_smbus_fd(1) == I2C_SUCCESS && !depth);
    close_fails = 1;
    int status = smbus_cleanup(1);
    assert(closes == 2);
    int released = smbus_fd[1] == -1;
    int balanced = !depth;
    int recovered = 0;
    if (released && balanced) {
        close_fails = 0;
        recovered = open_smbus_fd(1) == I2C_SUCCESS && opens == 4 &&
                    smbus_cleanup(1) == I2C_SUCCESS && closes == 3 && !depth;
    }
    printf("%d %d %d %d %d\n", open_balanced, balanced, released, recovered, status);
    return 0;
}
