/* Exercise the recorded probe's actual sender, ticket owner and predicates.
 * Keep bridge.c byte-identical to the source in the QNX boot receipts. */
#define main recorded_bridge_main
#include "../../trace/examples/fifo/src/bridge.c"
#undef main

#ifdef HUB_GUARD
#include HUB_GUARD
#endif

/* Two more requests after the nine-bit collision test the next reuse. */
enum { LAST_GAP = 1026 };

static void inspect(pid_t child) {
    Token held = {0, 0, 0};
    for (int gap = 0; gap <= LAST_GAP; ++gap) {
        Command c;
        Token pulse = observe(&c, child);
        require(c.serial == 41 + gap, "request order");
        require(pulse.slot == c.active.slot && pulse.ticket == c.active.ticket &&
                pulse.generation == c.active.generation, "wire");
        require(c.pressure == (gap == LAST_GAP), "reservation");
        if (!gap) {
            require(pulse.slot == 0 && pulse.generation == 1 && pulse.ticket == 0, "initial token");
            held = pulse;
        } else {
            /* The oldest pulse stays held across *every* comparison. Only
             * the predicate sees the token pair. No serial or expected value. */
            int stale8 = wraps(held, c.active, 8), valid8 = wraps(pulse, c.active, 8);
            int stale9 = wraps(held, c.active, 9), valid9 = wraps(pulse, c.active, 9);
            int stale = leased(held, c.active), valid = leased(pulse, c.active);
            printf("%d %d %d %d %d %d %d %d %d %d",
                   gap, pulse.slot, pulse.generation, pulse.ticket,
                   stale8, valid8, stale9, valid9, stale, valid);
#ifdef HUB_GUARD
            int false_alert = !!pulse_accept(held, c.active);
            int current = !!pulse_accept(pulse, c.active);
            printf(" %d %d", false_alert, current);
#endif
            putchar('\n');
        }
        reply((Ack){gap > 0, gap == LAST_GAP});
    }
}

int main(void) {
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
    puts("PULSE-SWEEP 1 QNX");
#else
    close(cmd[1]);
    close(resp[0]);
    puts("PULSE-SWEEP 1 HOST");
#endif
    inspect(child);
    int status;
    require(waitpid(child, &status, 0) == child && WIFEXITED(status) &&
            !WEXITSTATUS(status), "sender exit");
    finish();
    puts("END");
    return fflush(stdout) == EOF ? 2 : 0;
}
