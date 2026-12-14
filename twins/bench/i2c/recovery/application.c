/* Reuse the lifecycle harness. The application returns before the observer
 * attempts a read in the same address space. The sample itself never retries. */
#include <signal.h>
#include <stdbool.h>
#include <time.h>
#include <sys/neutrino.h>
#include <devctl.h>
#include <stdlib.h>
#include <stdio.h>
#include <errno.h>
static unsigned delivered;
static int counted(int fd, int op, void *buf, size_t n, int *status) {
    int rc = devctl(fd,op,buf,n,status);
    if (rc != EOK) { fprintf(stderr,"devctl failed %d\n",rc); exit(74); }
    ++delivered;
    return rc;
}
#define devctl counted
#define main standalone_probe
#include "probe.c"
#undef main
#undef devctl
static int stop_first, observed = SKIP;
static pid_t source_pid;
static int during_cleanup(unsigned bus) {
    CHECK(observed == SKIP && delivered > 0 && bus == 1 && opened == 1);
    if (stop_first) finish(source_pid,delivered,42);
    observed = smbus_cleanup(bus);
    if (!stop_first) finish(source_pid,delivered,42);
    CHECK(closed == 1 && close_error == (stop_first ? EBADF : 0));
    return observed;
}

#define smbus_cleanup during_cleanup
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
#undef smbus_cleanup
#undef sleep
#undef usleep
#undef nanosleep

int main(int argc, char **argv) {
    alarm(35);
    CHECK(argc==2 && strlen(argv[1])==1 && (*argv[1]=='0'||*argv[1]=='1'));
    stop_first = *argv[1]-'0';
    source_pid = start("42");
#if CLIENT == 1 || CLIENT == 5 || CLIENT == 6
    int rc = sample_main(1,argv);
#elif CLIENT == 8
    char *args[] = {"test","0","0",NULL};
    int rc = sample_main(3,args);
#else
    int rc = sample_main();
#endif
    CHECK(observed != SKIP && opened == 1 && closed == 1);
    unsigned requests = delivered;
    int err = close_error;
    int cached = smbus_fd[1] != -1, lock = SKIP;
    pthread_t worker;
    CHECK(pthread_create(&worker,NULL,test_lock,&lock) == 0);
    CHECK(pthread_join(worker,NULL) == 0 && (lock == 0 || lock == EBUSY));
    int ready = lock == 0 && !cached;
    pid_t replacement = start("73");
    uint8_t value = 0;
    int retry = SKIP, last = SKIP;
    if (ready) {
        retry = smbus_read_byte_data(1,0x48,0,&value);
        CHECK(opened == 2 && retry == 0 && value == 73);
        last = smbus_cleanup(1);
        CHECK(last == 0 && close_error == 0 && closed == 2);
    }
    CHECK(delivered == requests + ready);
    finish(replacement,delivered - requests,73);
    fprintf(stderr,"APP %d %u %d %d %d %d %d %u %d %d\n",
        CLIENT,requests,err,observed,rc,cached,lock,value,retry,last);
    return rc;
}
