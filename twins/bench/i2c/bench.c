/* One process per observation. No device access. For the OS mode a private
 * /dev/null descriptor is closed twice, synchronously, with no other opens.
 * Only the final close reaches the code under test. */
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include "rpi_i2c.h"

static int os_mode, bus_fd, saw_ebadf;
static int opened, closed, transfers, fail_close, cleanup_rc = 99;
static int fake_open(const char *path, int flags) {
    assert(!strcmp(path, "/dev/i2c1") && flags == O_RDWR);
    ++opened;
    bus_fd = os_mode ? open("/dev/null", O_RDWR) : 51;
    assert(bus_fd >= 0);
    return bus_fd;
}
static int fake_close(int fd) {
    assert(fd == bus_fd);
    ++closed;
    if (os_mode) {
        if (fail_close && close(fd) != 0) abort();
        int result = close(fd);
        saw_ebadf = result == -1 && errno == EBADF;
        assert(fail_close ? saw_ebadf : result == 0);
        return result;
    }
    if (fail_close) { errno = EBADF; saw_ebadf = 1; return -1; }
    return 0;
}
#define open fake_open
#define close fake_close
#define perror(label) ((void)0)
#ifndef EOK
#define EOK 0
#endif
#undef PTHREAD_MUTEX_INITIALIZER
#define pthread_mutex_t int
#define PTHREAD_MUTEX_INITIALIZER 0
#define pthread_mutex_lock(m) do { assert(!*(m)); *(m) = 1; } while (0)
#define pthread_mutex_unlock(m) do { assert(*(m)); *(m) = 0; } while (0)
#include "helpers.inc"
#undef open
#undef close

static int transfer(unsigned bus, uint8_t *out, size_t size) {
    assert(bus == 1);
    ++transfers;
    if (size) memset(out, 42, size);
    return open_smbus_fd(bus);
}
int smbus_read_byte_data(unsigned b,uint8_t a,uint8_t r,uint8_t *data) { return transfer(b,data,1); }
int smbus_read_block_data(unsigned b,uint8_t a,uint8_t r,uint8_t *data,uint8_t n) { return transfer(b,data,n); }
int smbus_read_block(unsigned b,uint8_t a,uint8_t *data,uint8_t n) { return transfer(b,data,n); }
int smbus_write_byte_data(unsigned b,uint8_t a,uint8_t r,uint8_t v) { return transfer(b,NULL,0); }
int smbus_write_byte(unsigned b,uint8_t a,uint8_t v) { return transfer(b,NULL,0); }
int smbus_write_block(unsigned b,uint8_t a,const uint8_t *data,uint8_t n) { return transfer(b,NULL,0); }
int smbus_write_block_data(unsigned b,uint8_t a,uint8_t r,uint8_t *data,uint8_t n) { return transfer(b,NULL,0); }
static int observe_cleanup(unsigned b) {
    assert(cleanup_rc == 99);
    cleanup_rc = smbus_cleanup(b);
    return cleanup_rc;
}
#define smbus_cleanup observe_cleanup
#define main sample_main
#define sigaction(sig,sa,old) ((void)(sa))
#define sleep(t) ((void)0)
#if CLIENT == 2 || CLIENT == 8
#define usleep(t) ((void)(t))
#else
#define usleep(t) do { if ((t) >= 200000) running = false; } while (0)
#endif
#define nanosleep(t,rem) do { (void)(t); running = false; } while (0)
#if CLIENT == 8
#include "pca9685.c"
#endif
#include "program.c"
#undef main

int main(int argc, char **argv) {
    assert(argc == 3);
    os_mode = atoi(argv[2]);
    fail_close = atoi(argv[1]);
#if CLIENT == 1 || CLIENT == 5 || CLIENT == 6
    int rc = sample_main(1, argv);
#elif CLIENT == 8
    char *args[] = {"check", "0", "0", NULL};
    int rc = sample_main(3, args);
#else
    int rc = sample_main();
#endif
    assert(transfers > 0 && opened == 1 && closed == 1 && cleanup_rc != 99);
    assert(saw_ebadf == fail_close);
    fprintf(stderr, "OBS %d %d %d %d %d\n", transfers, closed, saw_ebadf, cleanup_rc, rc);
    return rc;
}
