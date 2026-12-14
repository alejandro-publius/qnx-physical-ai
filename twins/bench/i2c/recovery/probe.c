/* Run only in the isolated test guest. Never open a real I2C device.
 * Every read and close below is made by the sample library in this process.
 * The separate resource manager exits after acknowledging a stop receipt. */
#include <sys/neutrino.h>
#include <sys/wait.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <hw/i2c.h>
#include <devctl.h>
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
#include <unistd.h>
#include <process.h>
#include "rpi_i2c.h"

#define CHECK(x) do { if (!(x)) { fprintf(stderr,"probe line=%d errno=%d\n",__LINE__,errno); exit(77); } } while (0)
#define DEVICE "/dev/hub-i2c-test"
#define SERVICE "/system/bin/hub-case-bus"
enum { CLEAN, MISSING, PRECLOSED, RESTART, SKIP = 99 };
static int opened, closed, open_error, close_error, first_fd = -1;
static int observe_open(const char *name, int flags) {
    CHECK(!strcmp(name, "/dev/i2c1") && flags == O_RDWR);
    ++opened;
    int fd = open(DEVICE, flags);
    open_error = fd < 0 ? errno : 0;
    if (opened == 1) first_fd = fd;
    return fd;
}
static int observe_close(int fd) {
    ++closed;
    int rc = close(fd);
    close_error = rc < 0 ? errno : 0;
    return rc;
}
#define open observe_open
#define close observe_close
#define perror(label) ((void)0)
#include "rpi_i2c.c"
#undef perror
#undef open
#undef close

/* A path can briefly refer to a server that just exited. Only a
 * successful stat or a definite ENOENT completes the transition. */
static void wait_path(int present) {
    struct stat st;
    for (int i=0; i<500; ++i) {
        int rc = stat(DEVICE, &st);
        if (present && rc == 0) return;
        if (!present && rc == -1 && errno == ENOENT) return;
        CHECK(rc == 0 || errno == ENOENT || errno == ESRCH || errno == EINTR);
        usleep(10000);
    }
    CHECK(0);
}
static pid_t start(const char *value) {
    wait_path(0);
    /* A failed test must never leave the shell's output pipe open. */
    CHECK(fcntl(STDOUT_FILENO,F_SETFD,FD_CLOEXEC) == 0);
    CHECK(fcntl(STDERR_FILENO,F_SETFD,FD_CLOEXEC) == 0);
    pid_t pid = spawnl(P_NOWAIT, SERVICE, "hub-case-bus", value, (char *)NULL);
    CHECK(fcntl(STDOUT_FILENO,F_SETFD,0) == 0);
    CHECK(fcntl(STDERR_FILENO,F_SETFD,0) == 0);
    CHECK(pid > 0);
    wait_path(1);
    return pid;
}
static void finish(pid_t pid, unsigned count, unsigned value) {
    uint32_t receipt[3] = {0};
    int fd = open(DEVICE, O_RDONLY);
    CHECK(fd >= 0 && read(fd,receipt,sizeof(receipt)) == sizeof(receipt));
    CHECK(receipt[0] == 0x48554238u && receipt[1] == count && receipt[2] == value);
    /* The reply is the server's last action. Its channel can already be gone. */
    (void)close(fd);
    int status;
    CHECK(waitpid(pid,&status,0) == pid && WIFEXITED(status) && WEXITSTATUS(status) == 0);
    wait_path(0);
}
static void *test_lock(void *result) {
    int rc = pthread_mutex_trylock(&smbus_fd_mutex);
    if (rc == 0) CHECK(pthread_mutex_unlock(&smbus_fd_mutex) == 0);
    *(int *)result = rc;
    return NULL;
}
int main(int argc, char **argv) {
    alarm(25);
    CHECK(argc == 2 && strlen(argv[1]) == 1 && *argv[1] >= '0' && *argv[1] <= '3');
    int mode = *argv[1] - '0';
    wait_path(0);
    pid_t first = mode == MISSING ? -1 : start("42");
    uint8_t before = 0, after = 0;
    int initial = smbus_read_byte_data(1,0x48,0,&before);
    CHECK(opened == 1 && closed == 0);
    int cleanup = SKIP;
    if (mode == MISSING) {
        CHECK(initial == I2C_ERROR_NOT_CONNECTED && open_error == ENOENT && before == 0);
    } else {
        CHECK(initial == 0 && before == 42 && first_fd >= 0);
        if (mode == RESTART) finish(first,1,42);
        if (mode == PRECLOSED) CHECK(close(first_fd) == 0);
        cleanup = smbus_cleanup(1);
        CHECK(closed == 1);
        if (mode != RESTART) finish(first,1,42);
        if (mode == PRECLOSED) CHECK(close_error == EBADF);
        if (mode == CLEAN) CHECK(close_error == 0);
    }
    int oe = open_error, ce = close_error;
    int cached = smbus_fd[1] != -1;
    int lock = SKIP;
    pthread_t worker;
    CHECK(pthread_create(&worker,NULL,test_lock,&lock) == 0);
    CHECK(pthread_join(worker,NULL) == 0);
    CHECK(lock == 0 || lock == EBUSY);
    int ready = lock == 0 && !cached;
    pid_t next = start("73");
    int retry = SKIP, last = SKIP;
    if (ready) {
        retry = smbus_read_byte_data(1,0x48,0,&after);
        CHECK(opened == 2 && retry == 0 && after == 73);
        last = smbus_cleanup(1);
        CHECK(last == 0 && close_error == 0);
    }
    finish(next,ready ? 1 : 0,73);
    printf("READ %d %u %d %d %d %d %d %d %u %d %d\n",
        initial,before,oe,ce,cleanup,cached,lock,retry,after,last,opened);
    return 0;
}
