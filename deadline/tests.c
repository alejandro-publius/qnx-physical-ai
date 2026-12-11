#include "watchdog.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(cond) do { if (!(cond)) { \
    fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); exit(EXIT_FAILURE); \
} } while (0)

static void is(const struct wd_receipt *r, enum wd_signal signal, const char *verdict,
               const char *reason, uint64_t ns, uint64_t due, uint32_t epoch, uint32_t seq) {
    CHECK(r->signal == signal && !strcmp(wd_verdict(r), verdict) && !strcmp(wd_reason(r), reason));
    CHECK(r->at_ns == ns && r->due_ns == due && r->epoch == epoch && r->seq == seq);
}

static struct wd_receipt one(struct wd_result got) {
    CHECK(got.count == 1);
    return got.row[0];
}

static struct wd_result arrive(struct watchdog *w, uint64_t now, const char *row) {
    struct observation o;
    return wd_observe(w, now, observation_parse(row, &o) ? &o : NULL);
}

static void due(const struct watchdog *w, uint64_t wanted) {
    uint64_t until = 0;
    CHECK(wd_next_deadline(w, &until) && until == wanted);
}

static void startup_without_feed(void) {
    struct watchdog w;
    CHECK(wd_init(&w, 50, 25));
    due(&w, 75);
    CHECK(wd_advance(&w, 74).count == 0);
    struct wd_receipt r = one(wd_advance(&w, 75)); /* No observation was ever sent. */
    is(&r, WD_SILENCE, "HOLD", "silence", 75, 75, 1, 0);
    CHECK(r.tick == 0);
    CHECK(!wd_next_deadline(&w, NULL));
    CHECK(wd_advance(&w, 75).count == 0);
    CHECK(wd_advance(&w, 1000).count == 0);
}

static void recover_after_silence(void) {
    struct watchdog w;
    CHECK(wd_init(&w, 0, 100));
    struct wd_receipt r = one(arrive(&w, 10, "1,1,1,sample,300"));
    is(&r, WD_OBSERVATION, "HOLD", "recovering", 10, 0, 1, 1);
    r = one(arrive(&w, 20, "2,1,2,sample,300"));
    is(&r, WD_OBSERVATION, "CONTINUE", "clear", 20, 0, 1, 2);
    due(&w, 120);
    CHECK(wd_advance(&w, 119).count == 0);
    r = one(wd_advance(&w, 127));
    is(&r, WD_SILENCE, "HOLD", "silence", 127, 120, 1, 2);
    CHECK(r.tick == 2);
    r = one(arrive(&w, 127, "3,1,3,sample,950"));
    is(&r, WD_OBSERVATION, "HOLD", "recovering", 127, 0, 1, 3);
    due(&w, 227);
    r = one(arrive(&w, 128, "4,1,4,sample,300"));
    is(&r, WD_OBSERVATION, "CONTINUE", "clear", 128, 0, 1, 4);
    due(&w, 228);
}

static void tie_orders_expiry_first(void) {
    struct watchdog w;
    CHECK(wd_init(&w, 0, 10));
    CHECK(one(arrive(&w, 3, "1,1,1,sample,555")).policy == HOLD_RECOVERING);
    const struct wd_result tied = arrive(&w, 13, "2,1,2,sample,555");
    CHECK(tied.count == 2);
    is(&tied.row[0], WD_SILENCE, "HOLD", "silence", 13, 13, 1, 1);
    is(&tied.row[1], WD_OBSERVATION, "HOLD", "recovering", 13, 0, 1, 2);
    CHECK(wd_advance(&w, 13).count == 0);
    CHECK(one(arrive(&w, 14, "3,1,3,sample,555")).policy == REPLAY_CONTINUE);
    CHECK(wd_advance(&w, 23).count == 0); /* Old timer delivery doesn't disarm latest state. */
    due(&w, 24);
}

static void dubious_rows_do_not_extend_clock(void) {
    struct watchdog w;
    CHECK(wd_init(&w, 0, 20));
    CHECK(one(arrive(&w, 5, "1,1,1,sample,900")).policy == HOLD_RECOVERING);
    CHECK(one(arrive(&w, 6, "2,1,2,sample,900")).policy == REPLAY_CONTINUE);
    CHECK(one(arrive(&w, 7, "???")).policy == HOLD_MALFORMED);
    CHECK(one(arrive(&w, 10, "2,1,3,sample,900")).policy == HOLD_STALE_TICK);
    CHECK(one(arrive(&w, 11, "3,1,2,sample,900")).policy == HOLD_SEQUENCE);
    CHECK(one(arrive(&w, 12, "3,3,1,restart,0")).policy == HOLD_WRONG_EPOCH);
    CHECK(one(arrive(&w, 13, "3,2,3,sample,900")).policy == HOLD_WRONG_EPOCH);
    CHECK(one(arrive(&w, 20, "3,1,10,sample,900")).policy == HOLD_SEQUENCE_GAP);
    CHECK(one(arrive(&w, 21, "4,1,11,gap,0")).policy == HOLD_GAP);
    due(&w, 26);
    CHECK(wd_advance(&w, 25).count == 0);
    const struct wd_receipt r = one(wd_advance(&w, 26));
    is(&r, WD_SILENCE, "HOLD", "silence", 26, 26, 1, 11);
    CHECK(r.tick == 4);
    CHECK(!wd_next_deadline(&w, NULL));
}

static void near_means_alive_not_clear(void) {
    struct watchdog w;
    CHECK(wd_init(&w, 0, 10));
    CHECK(one(arrive(&w, 1, "1,1,1,sample,500")).policy == HOLD_RECOVERING);
    due(&w, 11);
    const struct wd_receipt r = one(arrive(&w, 10, "2,1,2,sample,299"));
    is(&r, WD_OBSERVATION, "HOLD", "near", 10, 0, 1, 2);
    due(&w, 20);
    CHECK(wd_advance(&w, 11).count == 0);
    CHECK(one(arrive(&w, 11, "3,1,3,sample,300")).policy == HOLD_RECOVERING);
    CHECK(one(arrive(&w, 11, "4,1,4,sample,300")).policy == REPLAY_CONTINUE);
    due(&w, 21);
}

static void restart_gets_new_deadline(void) {
    struct watchdog w;
    CHECK(wd_init(&w, 0, 10));
    CHECK(one(arrive(&w, 1, "1,1,1,sample,555")).policy == HOLD_RECOVERING);
    CHECK(one(arrive(&w, 2, "2,1,2,sample,555")).policy == REPLAY_CONTINUE);
    const struct wd_result result = arrive(&w, 12, "3,2,7,restart,0");
    CHECK(result.count == 2);
    is(&result.row[0], WD_SILENCE, "HOLD", "silence", 12, 12, 1, 2);
    is(&result.row[1], WD_OBSERVATION, "HOLD", "restart", 12, 0, 2, 7);
    due(&w, 22);
    CHECK(one(arrive(&w, 14, "4,1,3,sample,555")).policy == HOLD_WRONG_EPOCH);
    due(&w, 22);
    CHECK(one(arrive(&w, 14, "4,2,8,sample,555")).policy == HOLD_RECOVERING);
    CHECK(one(arrive(&w, 15, "5,2,9,sample,555")).policy == REPLAY_CONTINUE);
    due(&w, 25);
}

static void time_regression_is_hold(void) {
    struct watchdog w;
    CHECK(wd_init(&w, 100, 20));
    struct wd_receipt r = one(wd_advance(&w, 99));
    is(&r, WD_CLOCK_REGRESSION, "HOLD", "clock_regression", 99, 0, 1, 0);
    CHECK(one(arrive(&w, 101, "1,1,1,sample,900")).policy == HOLD_RECOVERING);
    CHECK(one(arrive(&w, 102, "2,1,2,sample,901")).policy == REPLAY_CONTINUE);
    r = one(arrive(&w, 101, "3,1,3,sample,902"));
    is(&r, WD_CLOCK_REGRESSION, "HOLD", "clock_regression", 101, 0, 1, 2);
    due(&w, 122);
    CHECK(one(arrive(&w, 100, "3,2,7,restart,0")).signal == WD_CLOCK_REGRESSION);
    r = one(arrive(&w, 102, "3,1,3,sample,902"));
    is(&r, WD_OBSERVATION, "HOLD", "recovering", 102, 0, 1, 3);
    CHECK(one(arrive(&w, 103, "4,1,4,sample,902")).policy == REPLAY_CONTINUE);
    due(&w, 123);
}

static void invalid_configuration_never_arms(void) {
    struct watchdog w;
    CHECK(!wd_init(&w, 0, 0));
    struct wd_receipt r = one(arrive(&w, 0, "1,1,1,sample,1000"));
    is(&r, WD_BAD_CONFIG, "HOLD", "bad_config", 0, 0, 1, 0);
    CHECK(!wd_next_deadline(&w, NULL));
    CHECK(!wd_init(&w, UINT64_MAX - 1, 2));
    r = one(wd_advance(&w, UINT64_MAX));
    is(&r, WD_BAD_CONFIG, "HOLD", "bad_config", UINT64_MAX, 0, 1, 0);
    CHECK(!wd_next_deadline(&w, NULL));
}

static void overflow_keeps_existing_deadline(void) {
    struct watchdog w;
    const uint64_t end = UINT64_MAX;
    CHECK(wd_init(&w, end - 10, 10));
    CHECK(one(arrive(&w, end - 10, "1,1,1,sample,300")).policy == HOLD_RECOVERING);
    due(&w, end);
    struct wd_receipt r = one(arrive(&w, end - 9, "2,1,2,sample,320"));
    is(&r, WD_DEADLINE_OVERFLOW, "HOLD", "deadline_overflow", end - 9, 0, 1, 1);
    CHECK(r.tick == 1);
    due(&w, end);
    CHECK(wd_advance(&w, end - 1).count == 0);
    const struct wd_result result = arrive(&w, end, "2,2,8,restart,0");
    CHECK(result.count == 2);
    is(&result.row[0], WD_SILENCE, "HOLD", "silence", end, end, 1, 1);
    is(&result.row[1], WD_DEADLINE_OVERFLOW, "HOLD", "deadline_overflow", end, 0, 1, 1);
    CHECK(!wd_next_deadline(&w, NULL));
    CHECK(wd_advance(&w, end).count == 0);
    CHECK(wd_advance(&w, 0).count == 1); /* A wrap cannot appear as future time. */
    CHECK(!wd_next_deadline(&w, NULL));
}

static unsigned tests;
static void run(const char *name, void (*test)(void)) {
    test();
    printf("ok %u - %s\n", ++tests, name);
}

int main(void) {
    run("startup expiry even if no sender ever starts", startup_without_feed);
    run("no-message interval causes one HOLD; two healthy arrivals restore progress", recover_after_silence);
    run("exact-deadline arrival orders silence first; stale timer does not re-fire", tie_orders_expiry_first);
    run("malformed, reordered, old-epoch, missing sequence and gap rows do not refresh", dubious_rows_do_not_extend_clock);
    run("near reading refreshes cadence without authorizing progress", near_means_alive_not_clear);
    run("accepted epoch restart re-arms with new identity and clears the streak", restart_gets_new_deadline);
    run("clock regression rejects input without advancing either watermark", time_regression_is_hold);
    run("zero-cadence or overflowing startup configuration stays disabled", invalid_configuration_never_arms);
    run("later deadline overflow holds and preserves an already armed limit", overflow_keeps_existing_deadline);
    printf("passed %u deterministic watchdog scenarios\n", tests);
    return EXIT_SUCCESS;
}
