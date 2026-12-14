/* Each invocation runs one sample, with real QNX open, devctl, mutex and
 * close. The service lives at a private path. No physical bus is opened. */
#include <sys/neutrino.h>
#include <sys/types.h>
#include <hw/i2c.h>
#include <devctl.h>
#include <stdbool.h>
#include <stdint.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
#include <signal.h>
#include <unistd.h>
#include <time.h>
#include "rpi_i2c.h"

static int calls, receipt_count, bad, inject, clean_rc = 99, close_count, busfd = -1;
static void require_ok(int ok, int line) {
    if (!ok) { fprintf(stderr,"CHECK-%d-%d\n",line,errno); exit(77); }
}
#define REQUIRE(c) require_ok(!!(c),__LINE__)
static int test_open(const char *name, int flags) {
    REQUIRE(busfd == -1 && !strcmp(name,"/dev/i2c1") && flags == O_RDWR);
    busfd = open("/dev/hub-i2c-test",flags);
    REQUIRE(busfd >= 0);
    return busfd;
}
static int test_devctl(int fd, int op, void *buf, size_t n, int *status) {
    REQUIRE(fd == busfd);
    int rc = devctl(fd,op,buf,n,status);
    if (rc != EOK) { fprintf(stderr,"devctl-%d-%d-%zu\n",rc,op,n); exit(76); }
    ++calls;
    return rc;
}
static int test_close(int fd) {
    REQUIRE(fd == busfd && ++close_count == 1);
    uint32_t proof[2];
    REQUIRE(read(fd,proof,sizeof(proof)) == sizeof(proof));
    REQUIRE(proof[0] == 0x48554238u && proof[1] > 0 && proof[1] == (uint32_t)calls);
    receipt_count = proof[1];
    if (inject) REQUIRE(close(fd) == 0);
    int rc = close(fd);
    bad = rc == -1 && errno == EBADF;
    REQUIRE(inject ? bad : rc == 0);
    return rc;
}
#define open test_open
#define close test_close
#define devctl test_devctl
#define perror(label) ((void)0)
#include "rpi_i2c.c"
#undef open
#undef close
#undef devctl
#undef perror

static int observe_cleanup(unsigned bus) {
    REQUIRE(clean_rc == 99);
    clean_rc = smbus_cleanup(bus);
    return clean_rc;
}
#define smbus_cleanup observe_cleanup
#define main sample_main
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
    REQUIRE(argc == 2);
    inject = atoi(argv[1]);
#if CLIENT == 1 || CLIENT == 5 || CLIENT == 6
    int rc = sample_main(1,argv);
#elif CLIENT == 8
    char *args[] = {"test","0","0",NULL};
    int rc = sample_main(3,args);
#else
    int rc = sample_main();
#endif
    REQUIRE(calls > 0 && receipt_count == calls && close_count == 1 && clean_rc != 99);
    fprintf(stderr,"ROW %d %d %d %d %d %d\n",CLIENT,calls,receipt_count,bad,clean_rc,rc);
    return rc;
}
