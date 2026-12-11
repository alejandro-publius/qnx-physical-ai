#include "watchdog.h"

static bool sum_u64(uint64_t a, uint64_t b, uint64_t *out) {
    if (b > UINT64_MAX - a) return false;
    *out = a + b;
    return true;
}

bool wd_init(struct watchdog *w, uint64_t start_ns, uint64_t cadence_ns) {
    *w = (struct watchdog){ .now_ns = start_ns, .cadence_ns = cadence_ns };
    observer_init(&w->observer);
    w->configured = cadence_ns != 0 && sum_u64(start_ns, cadence_ns, &w->due_ns);
    w->armed = w->configured; /* Even a producer that never starts can time out. */
    return w->configured;
}

bool wd_next_deadline(const struct watchdog *w, uint64_t *out_ns) {
    if (!w->armed) return false;
    if (out_ns) *out_ns = w->due_ns;
    return true;
}

static void record(struct wd_result *result, enum wd_signal s, enum decision d,
                   uint64_t at_ns, uint64_t due_ns, const struct observer *o) {
    result->row[result->count++] = (struct wd_receipt){
        .signal = s, .policy = d, .at_ns = at_ns, .due_ns = due_ns,
        .tick = o->tick, .epoch = o->epoch, .seq = o->seq
    };
}

/* Use the broker's existing fail-closed path to reset clear streak, not identity. */
static void hold_policy(struct watchdog *w) { (void)observer_step(&w->observer, NULL); }

static bool check_time(struct watchdog *w, uint64_t ns, struct wd_result *result) {
    if (!w->configured) {
        record(result, WD_BAD_CONFIG, HOLD_MALFORMED, ns, 0, &w->observer);
        return false;
    }
    if (ns < w->now_ns) {
        hold_policy(w);
        record(result, WD_CLOCK_REGRESSION, HOLD_MALFORMED, ns, 0, &w->observer);
        return false; /* No identity is committed and due_ns stays armed if it was. */
    }

    w->now_ns = ns;
    if (w->armed && ns >= w->due_ns) {
        hold_policy(w);
        record(result, WD_SILENCE, HOLD_MALFORMED, ns, w->due_ns, &w->observer);
        w->armed = false;
    }
    return true;
}

/* "Near" is a healthy sensor arrival, though it still vetoes replay progress. */
static bool refreshes_cadence(enum decision d) {
    return d == HOLD_NEAR || d == HOLD_RECOVERING || d == REPLAY_CONTINUE || d == HOLD_RESTART;
}

struct wd_result wd_advance(struct watchdog *w, uint64_t now_ns) {
    struct wd_result r = {0};
    (void)check_time(w, now_ns, &r);
    return r;
}

struct wd_result wd_observe(struct watchdog *w, uint64_t now_ns, const struct observation *e) {
    struct wd_result r = {0};
    if (!check_time(w, now_ns, &r)) return r;

    struct observer next = w->observer; /* Publish identity only after deadline arithmetic succeeds. */
    const enum decision d = observer_step(&next, e);
    if (refreshes_cadence(d)) {
        uint64_t due;
        if (!sum_u64(now_ns, w->cadence_ns, &due)) {
            hold_policy(w);
            record(&r, WD_DEADLINE_OVERFLOW, HOLD_MALFORMED, now_ns, 0, &w->observer);
            return r;
        }
        w->due_ns = due;
        w->armed = true;
    }
    w->observer = next;
    record(&r, WD_OBSERVATION, d, now_ns, 0, &w->observer);
    return r;
}

const char *wd_reason(const struct wd_receipt *r) {
    switch (r->signal) {
    case WD_OBSERVATION: return decision_reason(r->policy);
    case WD_SILENCE: return "silence";
    case WD_CLOCK_REGRESSION: return "clock_regression";
    case WD_DEADLINE_OVERFLOW: return "deadline_overflow";
    case WD_BAD_CONFIG: return "bad_config";
    }
    return "bad_config";
}

const char *wd_verdict(const struct wd_receipt *r) {
    return r->signal == WD_OBSERVATION ? decision_label(r->policy) : "HOLD";
}
