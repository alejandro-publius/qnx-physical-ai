/* Runs only in the isolated QEMU guest. Bound the perturbation even on early exit. */
#include <stdio.h>
#include <stdint.h>
#include <time.h>
#include <sys/syspage.h>
#include <sched.h>
#include <unistd.h>
#include <string.h>
static uint64_t ms(void) {
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t) != 0) return 0;
    return (uint64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}
static int priority(void) {
    struct sched_param p = {0};
    return sched_getparam(0, &p) == 0 ? p.sched_priority : -1;
}
int main(int argc, char **argv) {
    if (argc == 1) {
        printf("COMPILER qcc -Vgcc_ntox86_64 GCC %s\n", __VERSION__);
        printf("GUEST cpus=%u parent=%d\n", (unsigned)_syspage_ptr->num_cpu, priority());
        return 0;
    }
    if (argc != 2 || strcmp(argv[1], "load") != 0) return 2;
    struct sched_param p = {0};
    p.sched_priority = 12;
    if (sched_setscheduler(0, SCHED_FIFO, &p) < 0 ||
        sched_getscheduler(0) != SCHED_FIFO || priority() != 12) return 3;
    uint64_t start = ms();
    if (!start) return 4;
    volatile unsigned value = 7;
    unsigned cycles = 0;
    printf("LOAD START FIFO 12\n");
    fflush(stdout);
    FILE *ready = fopen("/tmp/hub-active","w");
    if (!ready || fclose(ready)) return 5;
    while (ms() - start < 210000 && cycles < 30000) {
        if (access("/tmp/hub-done", F_OK) == 0) {
            printf("LOAD END cycles=%u ms=%llu\n",cycles,(unsigned long long)(ms()-start));
            return cycles == 0;
        }
        uint64_t until = ms() + 6;
        do {
            for (int j=0; j<4096; ++j) value = value * 1664525u + 1013904223u;
        } while (ms() < until);
        ++cycles;
        usleep(2000);
    }
    return 6;
}
