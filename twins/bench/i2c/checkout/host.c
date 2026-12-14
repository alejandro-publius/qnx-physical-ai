/* Host adapter for recovery/application.c. A new process owns each observation.
 * The two services are doubles. File descriptors and the worker mutex are real.
 * No sample opens a device here. Only run trusted source. */
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include "rpi_i2c.h"
#define CHECK assert
#define SKIP 99
#ifndef EOK
#define EOK 0
#endif
static int opened, closed, close_error, descriptor = -1;
static unsigned delivered, generation, received;
static int observe_open(const char *path, int flags) {
    CHECK(!strcmp(path,"/dev/i2c1") && flags == O_RDWR && generation);
    descriptor = open("/dev/null",O_RDWR);
    CHECK(descriptor >= 0);
    ++opened;
    return descriptor;
}
static int observe_close(int fd) {
    CHECK(fd == descriptor);
    int rc = close(fd);
    close_error = rc ? errno : 0;
    ++closed;
    return rc;
}
#define open observe_open
#define close observe_close
#define perror(label) ((void)0)
#include "helpers.inc"
#undef open
#undef close
#undef perror
static int transfer(unsigned bus,uint8_t *bytes,size_t n) {
    CHECK(generation && bus == 1 && delivered < 10000);
    int rc = open_smbus_fd(bus);
    if (rc) return rc;
    ++delivered;
    ++received;
    if(n) memset(bytes,generation,n);
    return 0;
}
int smbus_read_byte_data(unsigned b,uint8_t a,uint8_t r,uint8_t *p){return transfer(b,p,1);}
int smbus_read_block_data(unsigned b,uint8_t a,uint8_t r,uint8_t *p,uint8_t n){return transfer(b,p,n);}
int smbus_read_block(unsigned b,uint8_t a,uint8_t *p,uint8_t n){return transfer(b,p,n);}
int smbus_write_byte_data(unsigned b,uint8_t a,uint8_t r,uint8_t v){return transfer(b,NULL,0);}
int smbus_write_byte(unsigned b,uint8_t a,uint8_t v){return transfer(b,NULL,0);}
int smbus_write_block(unsigned b,uint8_t a,const uint8_t *p,uint8_t n){return transfer(b,NULL,0);}
int smbus_write_block_data(unsigned b,uint8_t a,uint8_t r,uint8_t *p,uint8_t n){return transfer(b,NULL,0);}
static pid_t start(const char *value) {
    CHECK(!generation);
    generation = (unsigned)atoi(value);
    received = 0;
    return (pid_t)generation;
}
static void finish(pid_t pid,unsigned count,unsigned value) {
    CHECK((unsigned)pid == generation && value == generation && count == received);
    /* The service disappears before cleanup. No other open occurs between
       the two closes. The sample observes the actual EBADF on its descriptor. */
    if (value == 42 && !closed) CHECK(close(descriptor) == 0);
    generation = 0;
}
static void *test_lock(void *result) {
    int rc = pthread_mutex_trylock(&smbus_fd_mutex);
    if (!rc) CHECK(pthread_mutex_unlock(&smbus_fd_mutex) == 0);
    CHECK(!rc || rc == EBUSY);
    *(int *)result = rc;
    return NULL;
}
#define sigaction(sig,sa,old) ((void)(sa))
#include "application.inc"
