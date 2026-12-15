/* Exercise the recorded probe's actual sender, ticket owner and predicates.
 * Keep bridge.c byte-identical to the source in the QNX boot receipts. */
#define main recorded_bridge_main
#include "../../trace/examples/fifo/src/bridge.c"
#undef main

#ifdef HUB_GUARD
#include HUB_GUARD
#endif
#ifdef __QNXNTO__
#include <sys/syspage.h>
#endif

/* Two more requests after the nine-bit collision test the next reuse. */
enum { LAST_GAP = 1026, TRIALS = 100 };

/* In a repeat run, log every row once and every error on every trial.
 * The ordered checksum folds all ten unsigned fields, including successes.
 * It is a comparison against the arithmetic model, not a file signature. */
static void inspect(pid_t child, int trial) {
    Token held = {0, 0, 0};
    uint32_t digest = 2166136261u;
    int errors[3] = {0, 0, 0};
    ns paused = 0;
    int pause_before = trial && ((trial - 1) & 1);
    int pause_after = trial && ((trial - 1) & 2);
    for (int gap = 0; gap <= LAST_GAP; ++gap) {
        Command c;
        if (gap == 1024 && pause_before) {
            ns start = now();
            pause_ms(1);
            paused += now() - start;
        }
        Token pulse = observe(&c, child);
        require(c.serial == 41 + gap, "request order");
        require(pulse.slot == c.active.slot && pulse.ticket == c.active.ticket &&
                pulse.generation == c.active.generation, "wire");
        require(c.pressure == (gap == LAST_GAP), "reservation");
        if (!gap) {
            require(pulse.slot == 0 && pulse.generation == 1 && pulse.ticket == 0, "initial token");
            held = pulse;
        } else {
            if (gap == 1024 && pause_after) {
                ns start = now();
                pause_ms(1);
                paused += now() - start;
            }
            /* The oldest pulse stays held across *every* comparison. Only
             * the predicate sees the token pair. No serial or expected value. */
            int stale8 = wraps(held, c.active, 8), valid8 = wraps(pulse, c.active, 8);
            int stale9 = wraps(held, c.active, 9), valid9 = wraps(pulse, c.active, 9);
            int stale = leased(held, c.active), valid = leased(pulse, c.active);
            int fields[] = {gap, pulse.slot, pulse.generation, pulse.ticket,
                            stale8, valid8, stale9, valid9, stale, valid};
            for (int k = 0; k < 10; ++k)
                digest = (digest ^ (uint32_t)fields[k]) * 16777619u;
            errors[0] += stale8 + !valid8;
            errors[1] += stale9 + !valid9;
            errors[2] += stale + !valid;
            if (trial <= 1 || stale8 || !valid8 || stale9 || !valid9 || stale || !valid) {
                for (int k = 0; k < 10; ++k)
                    printf(k ? " %d" : "%d", fields[k]);
#ifdef HUB_GUARD
                int false_alert = !!pulse_accept(held, c.active);
                int current = !!pulse_accept(pulse, c.active);
                printf(" %d %d", false_alert, current);
#endif
                putchar('\n');
            }
        }
        reply((Ack){gap > 0, gap == LAST_GAP});
    }
    if (trial)
        printf("CHECK %d %d %d %d %08x %llu\n", LAST_GAP, errors[0], errors[1],
               errors[2], (unsigned)digest, paused);
}

static void run_pair(int trial) {
    alarm(30);
    setup();
    pid_t parent = getpid(), child = fork();
    require(child >= 0, "fork");
    if (!child) {
        alarm(25);
        connect_sender(parent);
        send_series(LAST_GAP);
        close_sender();
        _exit(0);
    }
#ifdef __QNXNTO__
    if (!trial) puts("PULSE-SWEEP 1 QNX");
#else
    close(cmd[1]);
    close(resp[0]);
    if (!trial) puts("PULSE-SWEEP 1 HOST");
#endif
    if (trial) printf("TRIAL %d %ld %d\n", trial, (long)child, (trial - 1) % 4);
    inspect(child, trial);
    int status;
    require(waitpid(child, &status, 0) == child && WIFEXITED(status) &&
            !WEXITSTATUS(status), "sender exit");
    finish();
    require(fflush(stdout) != EOF, "flush");
    alarm(0);
}

int main(int argc, char **argv) {
    if (argc == 1) {
        run_pair(0);
    } else {
#ifdef HUB_GUARD
        (void)argv;
        require(0, "repeat is for built-in guards only");
#else
        require(argc == 3 && !strcmp(argv[1], "--repeat") &&
                strlen(argv[2]) == 32 && strspn(argv[2], "0123456789abcdef") == 32, "run id");
#ifdef __QNXNTO__
        struct utsname u;
        require(!uname(&u), "uname");
#if defined(__aarch64__)
        const char *arch = "aarch64le";
#elif defined(__x86_64__)
        const char *arch = "x86_64";
#else
#error "Unrecognized QNX target"
#endif
        printf("PULSE-SWEEP 2 %s %s %s %u ", u.sysname, u.release, arch,
               (unsigned)_syspage_ptr->num_cpu);
#else
        printf("PULSE-SWEEP 2 HOST - - 0 ");
#endif
        printf("%s %s %d %ld\n", HUB_SOURCE, argv[2], TRIALS, (long)getpid());
        for (int trial = 1; trial <= TRIALS; ++trial) run_pair(trial);
#endif
    }
    puts("END");
    return fflush(stdout) == EOF ? 2 : 0;
}
