/* Run a single pinned MotorKit command in a fresh POSIX process. No device
 * is opened. Timing calls are suppressed and the bus is an in-memory fixture.
 * Descriptors, close failures, mutexes and the application's exit are real. */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <rpi_i2c.h>
#ifndef EOK
#define EOK 0
#endif
#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif
#define CHECK(x) do { if (!(x)) { fprintf(stderr, "Harness failure at line %d\n",__LINE__); exit(70); } } while (0)

static int fd = -1, close_error, inject, close_count, cleanup_count, cleanup_result;
static unsigned transfers;
static uint8_t register_bank[256];

static int fake_open(const char *name, int flags) {
    CHECK(fd == -1 && !strcmp(name, "/dev/i2c1") && flags == O_RDWR);
    fd = open("/dev/null", O_RDWR);
    CHECK(fd >= 0);
    return fd;
}

static int sample_close(int descriptor) {
    CHECK(descriptor == fd && fd >= 0 && ++close_count == 1);
    /* No other thread or descriptor activity between the two closes. */
    if (inject) CHECK(close(fd) == 0);
    int rc = close(fd);
    close_error = rc ? errno : 0;
    CHECK(close_error == (inject ? EBADF : 0));
    return rc;
}

/* Emit a framing byte, length and payload for each operation, independently
 * of struct padding and CPU byte order. The Node runner hashes this transcript. */
static int transfer(int descriptor, int operation, void *msg, size_t n, int *status) {
    CHECK(descriptor == fd && !close_count && ++transfers < 10000);
    if (status) *status = 0;
    CHECK(fputc(operation, stdout) != EOF);
    if (operation == DCMD_I2C_SENDRECV) {
        struct i2c_recv_data_msg_t *r = msg;
        CHECK(r->hdr.slave.addr == 0x60 && r->hdr.slave.fmt == I2C_ADDRFMT_7BIT && r->hdr.stop);
        CHECK(n == sizeof(*r) + 1 && r->hdr.send_len == 1 && r->hdr.recv_len == 1);
        CHECK(fputc(2,stdout) != EOF && fputc(r->bytes[0],stdout) != EOF);
        r->bytes[0] = register_bank[r->bytes[0]];
        CHECK(fputc(r->bytes[0],stdout) != EOF);
    } else {
        struct i2c_send_data_msg_t *s = msg;
        unsigned len = s->hdr.len;
        CHECK(operation == DCMD_I2C_SEND && s->hdr.stop && s->hdr.slave.addr == 0x60);
        CHECK(s->hdr.slave.fmt == I2C_ADDRFMT_7BIT && (len == 2 || len == 5) && n == sizeof(*s) + len);
        CHECK(s->bytes[0] + len - 1 <= sizeof(register_bank));
        memcpy(register_bank + s->bytes[0], s->bytes + 1, len - 1);
        CHECK(fputc((int)len,stdout) != EOF && fwrite(s->bytes,1,len,stdout) == len);
    }
    return EOK;
}

#define open fake_open
#define close sample_close
#define devctl transfer
#define perror(label) ((void)0)
#include "common/rpi_i2c/rpi_i2c.c"
#undef perror
#undef devctl
#undef close
#undef open

static int observe_cleanup(unsigned bus) {
    CHECK(bus == 1 && ++cleanup_count == 1 && transfers > 0);
    cleanup_result = smbus_cleanup(bus);
    return cleanup_result;
}
#define smbus_cleanup observe_cleanup
#define printf(...) ((void)0)
#define usleep(delay) ((void)(delay))
#define nanospin_ns(delay) ((void)(delay))
#include "pca9685-servo-controller/c/lib/pca9685.c"
#include "adafruit-dc-stepper-hat/c/lib/motor_kit.c"
#define main sample_main
#if CLIENT == 1
#include "adafruit-dc-stepper-hat/c/motor/adafruit-dc-hat.c"
#elif CLIENT == 2
#include "adafruit-dc-stepper-hat/c/stepper/adafruit-stepper-hat.c"
#else
#error "Expected a DC or stepper sample"
#endif
#undef main
#undef printf
#undef usleep
#undef nanospin_ns
#undef smbus_cleanup

static void *inspect_lock(void *out) {
    int rc = pthread_mutex_trylock(&smbus_fd_mutex);
    CHECK(rc == 0 || rc == EBUSY);
    if (!rc) CHECK(pthread_mutex_unlock(&smbus_fd_mutex) == 0);
    *(int *)out = rc == EBUSY;
    return NULL;
}

int main(int argc, char **argv) {
    CHECK(argc == 2 && (!strcmp(argv[1],"0") || !strcmp(argv[1],"1")));
    inject = argv[1][0] == '1';
#if ORIGINAL
    /* The unpatched library leaves its static mutex zero-filled. Explicitly
     * initialize it for POSIX hosts where zero is not a valid initializer. */
    CHECK(pthread_mutex_init(&smbus_fd_mutex,NULL) == 0);
#endif
    motor_kit_destroy(NULL);
#if CHECKED
    CHECK(motor_kit_destroy_checked(NULL) == EINVAL);
#endif
    int rc = sample_main(1,argv);
    CHECK(cleanup_count == 1 && close_count == 1 && fflush(stdout) == 0);
    pthread_t worker;
    int locked = -1;
    CHECK(pthread_create(&worker,NULL,inspect_lock,&locked) == 0);
    CHECK(pthread_join(worker,NULL) == 0);
    fprintf(stderr,"MOTOR %u %d %d %d %d %d\n",transfers,close_error,cleanup_result,
            rc,smbus_fd[1] != -1,locked);
    return rc;
}
