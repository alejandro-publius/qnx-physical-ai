#include "relay.h"

#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(c) do { if (!(c)) { \
    fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #c); exit(EXIT_FAILURE); \
} } while (0)

struct wake {
    enum relay_wake kind;
    uint64_t at, expect_due; /* expect_due == 0 means indefinite, not immediate timeout. */
    const char *row;
    bool lost, unreadable;
};

struct trace {
    enum relay_source source;
    struct wd_receipt receipt;
    size_t attempted_replies;
};
struct fake {
    const struct wake *script;
    size_t count, next, sent, records;
    uint64_t now;
    bool fail_trace, started;
    struct trace log[40];
    char reply[20][RECEIPT_BYTES];
};

static bool clock_stub(void *arg, uint64_t *out) {
    const struct fake *f = arg;
    if (f->next && f->script[f->next - 1].unreadable) return false;
    *out = f->now;
    return true;
}

static bool ready_stub(void *arg) {
    struct fake *f = arg;
    CHECK(!f->started && !f->next);
    f->started = true;
    return true;
}

static enum relay_wake wait_stub(void *arg, const uint64_t *due, char text[CSV_ROW_BYTES]) {
    struct fake *f = arg;
    CHECK(f->started && f->next < f->count);
    const struct wake *step = &f->script[f->next++];
    CHECK(step->expect_due ? due && *due == step->expect_due : due == NULL);
    f->now = step->at;
    if (step->row) {
        CHECK(step->kind == RELAY_ROW && strlen(step->row) < CSV_ROW_BYTES);
        strcpy(text, step->row);
    }
    return step->kind;
}

static bool reply_stub(void *arg, const char reply[RECEIPT_BYTES]) {
    struct fake *f = arg;
    CHECK(f->script[f->next - 1].kind == RELAY_ROW && f->sent < 20);
    memcpy(f->reply[f->sent++], reply, RECEIPT_BYTES);
    return !f->script[f->next - 1].lost;
}

static bool trace_stub(void *arg, enum relay_source source, const struct wd_receipt *receipt) {
    struct fake *f = arg;
    CHECK(f->started && f->records < 40);
    f->log[f->records++] = (struct trace){ source, *receipt, f->sent };
    return !f->fail_trace;
}

static const struct relay_io fake_io = { clock_stub, ready_stub, wait_stub, trace_stub, reply_stub };

#define RUN(tl) (struct fake){ .script = (tl), .count = sizeof(tl) / sizeof((tl)[0]) }

static void silence_and_exact_tie(void) {
    const struct wake timeline[] = {
        { RELAY_ROW, 10, 100, "1,1,1,sample,500", false, false },
        { RELAY_ROW, 20, 110, "2,1,2,sample,600", false, false },
        { RELAY_TIMEOUT, 119, 120, NULL, false, false }, /* An early wake cannot disarm it. */
        { RELAY_CONTROL, 119, 120, NULL, false, false },
        { RELAY_TIMEOUT, 120, 120, NULL, false, false },
        { RELAY_CONTROL, 130, 0, NULL, false, false },
        { RELAY_ROW, 150, 0, "3,1,3,sample,600", false, false },
        { RELAY_ROW, 160, 250, "4,1,4,sample,600", false, false },
        { RELAY_ROW, 260, 260, "5,1,5,sample,600", false, false },
        { RELAY_PEER_LEFT, 265, 360, NULL, false, false },
        { RELAY_ROW, 270, 360, "6,1,6,sample,600", false, false },
        { RELAY_ROW, 280, 370, "7,1,7,sample,600", false, false },
        { RELAY_DONE, 281, 380, NULL, false, false }
    };
    struct fake f = RUN(timeline);
    CHECK(relay_run(&fake_io, &f, 100) == RELAY_OK && f.next == f.count);
    CHECK(f.records == 10 && f.sent == 7);
    CHECK(!strcmp(f.reply[1], "2,1,2,CONTINUE,clear"));
    CHECK(f.log[2].source == RELAY_RECEIVE_TIMEOUT && f.log[2].receipt.signal == WD_SILENCE);
    CHECK(f.log[2].receipt.due_ns == 120 && f.log[2].receipt.at_ns == 120);
    CHECK(f.log[2].attempted_replies == 2 && f.log[2].receipt.seq == 2);
    CHECK(!strcmp(f.reply[2], "3,1,3,HOLD,recovering"));
    CHECK(f.log[5].source == RELAY_ARRIVAL && f.log[5].receipt.signal == WD_SILENCE);
    CHECK(f.log[6].receipt.policy == HOLD_RECOVERING && f.log[6].receipt.seq == 5);
    CHECK(f.log[5].attempted_replies == 4 && f.log[6].attempted_replies == 4);
    CHECK(f.log[7].source == RELAY_DISCONNECT && f.log[7].receipt.policy == HOLD_MALFORMED);
    CHECK(!strcmp(f.reply[6], "7,1,7,CONTINUE,clear"));
}

static void startup_silent_producer(void) {
    const struct wake timeline[] = {
        { RELAY_TIMEOUT, 12, 10, NULL, false, false },
        { RELAY_CONTROL, 30, 0, NULL, false, false },
        { RELAY_DONE, 99, 0, NULL, false, false }
    };
    struct fake f = RUN(timeline);
    CHECK(relay_run(&fake_io, &f, 10) == RELAY_OK);
    CHECK(f.sent == 0 && f.records == 1);
    const struct trace *log = &f.log[0];
    CHECK(log->source == RELAY_RECEIVE_TIMEOUT && log->receipt.signal == WD_SILENCE);
    CHECK(log->receipt.tick == 0 && log->receipt.epoch == 1 && log->receipt.seq == 0);
    CHECK(log->receipt.at_ns == 12 && log->receipt.due_ns == 10);
}

static void legacy_receipts_are_unchanged_without_expiry(void) {
    const char *rows[] = {
        "1,1,1,sample,300", "2,1,2,sample,600", "3,1,3,sample,299",
        "4,1,4,gap,0", "5,1,8,sample,800", "6,1,8,sample,800", "7,2,10,restart,0",
        "8,1,9,sample,900", "8,2,11,sample,900", "9,2,12,sample,900", "bad-sensor-row"
    };
    enum { N = sizeof(rows) / sizeof(rows[0]), cadence = 100 };
    struct wake script[N + 1];
    const uint64_t due[] = {100, 101, 102, 103, 103, 103, 103, 107, 107, 109, 110};
    for (size_t i = 0; i < N; ++i) script[i] = (struct wake){ RELAY_ROW, i+1, due[i], rows[i], false, false };
    script[N] = (struct wake){ RELAY_DONE, N+1, 110, NULL, false, false };
    struct fake f = RUN(script);
    CHECK(relay_run(&fake_io, &f, cadence) == RELAY_OK && f.sent == N && f.records == N);
    struct observer prior;
    observer_init(&prior);
    for (size_t i = 0; i < N; ++i) {
        char legacy[RECEIPT_BYTES] = {0};
        format_receipt(&prior, rows[i], legacy);
        CHECK(!memcmp(legacy, f.reply[i], RECEIPT_BYTES));
    }
    CHECK(f.log[7].receipt.epoch == 2 && !strcmp(f.reply[7], "8,1,9,HOLD,wrong_epoch"));
}

static void bad_wire_and_lost_ack_clear_streak(void) {
    const struct wake timeline[] = {
        { RELAY_ROW, 1, 100, "1,1,1,sample,900", false, false },
        { RELAY_BAD_FRAME, 2, 101, NULL, false, false },
        { RELAY_ROW, 3, 101, "2,1,2,sample,900", false, false },
        { RELAY_ROW, 4, 103, "3,1,3,sample,900", true, false },
        { RELAY_ROW, 5, 104, "4,1,4,sample,900", false, false },
        { RELAY_ROW, 6, 105, "5,1,5,sample,900", false, false },
        { RELAY_DONE, 7, 106, NULL, false, false }
    };
    struct fake f = RUN(timeline);
    CHECK(relay_run(&fake_io, &f, 100) == RELAY_OK && f.records == 7 && f.sent == 5);
    CHECK(f.log[1].source == RELAY_BAD_WIRE && f.log[1].receipt.policy == HOLD_MALFORMED);
    CHECK(!strcmp(f.reply[1], "2,1,2,HOLD,recovering"));
    CHECK(f.log[4].source == RELAY_ACK_LOST && f.log[4].receipt.seq == 3);
    CHECK(!strcmp(f.reply[3], "4,1,4,HOLD,recovering"));
    CHECK(!strcmp(f.reply[4], "5,1,5,CONTINUE,clear"));
}

static void regressions_and_clock_failures_abort(void) {
    const struct wake regression[] = {
        { RELAY_ROW, 9, 100, "1,1,1,sample,900", false, false },
        { RELAY_ROW, 8, 109, "2,1,2,sample,900", false, false }
    };
    struct fake f = RUN(regression);
    CHECK(relay_run(&fake_io, &f, 100) == RELAY_CLOCK_ERROR && f.records == 2 && f.sent == 1);
    CHECK(f.log[1].receipt.signal == WD_CLOCK_REGRESSION && f.log[1].receipt.seq == 1);
    const struct wake unreadable[] = {
        { RELAY_ROW, 42, 100, "1,1,1,sample,900", false, true }
    };
    f = RUN(unreadable);
    CHECK(relay_run(&fake_io, &f, 100) == RELAY_CLOCK_ERROR && !f.records && !f.sent);
    f = RUN(unreadable);
    f.now = UINT64_MAX;
    CHECK(relay_run(&fake_io, &f, 1) == RELAY_BAD_CADENCE && !f.started && !f.next);
    const struct wake rx_failure[] = { { RELAY_RECEIVE_ERROR, 0, 100, NULL, false, false } };
    f = RUN(rx_failure);
    CHECK(relay_run(&fake_io, &f, 100) == RELAY_WAIT_ERROR && !f.records && !f.sent);
    f = RUN(regression);
    f.fail_trace = true;
    CHECK(relay_run(&fake_io, &f, 100) == RELAY_TRACE_ERROR && f.records == 1 && !f.sent);
}

static void monotonic_conversion_bounds(void) {
    uint64_t ns = 0;
    CHECK(relay_clock_ns(0, 0, &ns) && ns == 0);
    CHECK(relay_clock_ns(1, 900, &ns) && ns == UINT64_C(1000000900));
    CHECK(!relay_clock_ns(-1, 0, &ns));
    CHECK(!relay_clock_ns(0, -1, &ns));
    CHECK(!relay_clock_ns(0, 1000000000, &ns));
    CHECK(relay_clock_ns(INTMAX_C(18446744073), INTMAX_C(709551615), &ns) && ns == UINT64_MAX);
    CHECK(!relay_clock_ns(INTMAX_C(18446744073), INTMAX_C(709551616), &ns));
    CHECK(!relay_clock_ns(INTMAX_C(18446744074), 0, &ns));
}

static unsigned n;
static void run(const char *name, void (*test)(void)) { test(); printf("ok %u - %s\n", ++n, name); }

int main(void) {
    run("receive timeout, early wake, no duplicate, exact arrival tie and two-sample recovery", silence_and_exact_tie);
    run("no producer ever connects, no fabricated reply", startup_silent_producer);
    run("no missed deadline preserves native reply bytes including invalid identity", legacy_receipts_are_unchanged_without_expiry);
    run("malformed wire and lost reply cancel clear streak", bad_wire_and_lost_ack_clear_streak);
    run("regression, clock failure, invalid cadence, receive failure and trace failure", regressions_and_clock_failures_abort);
    run("monotonic seconds/nanoseconds convert without signed or unsigned wrap", monotonic_conversion_bounds);
    printf("passed %u portable QNX relay scenarios (scripted clock/receive, no QNX runtime)\n", n);
    return EXIT_SUCCESS;
}
