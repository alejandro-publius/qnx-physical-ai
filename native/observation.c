#include "observation.h"

#include <stddef.h>
#include <string.h>

/* Signed int32 is the portable interchange ceiling, not the host's long size. */
static int unsigned_field(const char **start, char delimiter, int permit_zero, uint32_t *out) {
    const char *p = *start;
    uint32_t n = 0, digits = 0;
    if (*p < '0' || *p > '9') return 0;
    do {
        if (++digits > 10U) return 0;
        uint32_t digit = (uint32_t)(*p++ - '0');
        if (n > ((uint32_t)INT32_MAX - digit) / 10U) return 0;
        n = n * 10U + digit;
    } while (*p >= '0' && *p <= '9');
    if (*p != delimiter || (!permit_zero && !n)) return 0;
    *out = n;
    *start = delimiter != '\0' ? p + 1 : p;
    return 1;
}

int observation_parse(const char *row, struct observation *event) {
    if (!row || !event) return 0;
    struct observation v = {0};
    const char *p = row;
    if (!unsigned_field(&p, ',', 0, &v.tick) ||
        !unsigned_field(&p, ',', 0, &v.epoch) ||
        !unsigned_field(&p, ',', 0, &v.seq)) return 0;
    if (strncmp(p, "sample,", 7) == 0) { v.kind = EVENT_SAMPLE; p += 7; }
    else if (strncmp(p, "restart,", 8) == 0) { v.kind = EVENT_RESTART; p += 8; }
    else if (strncmp(p, "gap,", 4) == 0) { v.kind = EVENT_GAP; p += 4; }
    else return 0;
    if (!unsigned_field(&p, '\0', 1, &v.mm) || (v.kind != EVENT_SAMPLE && v.mm != 0)) return 0;
    *event = v; /* Only publish a complete row. */
    return 1;
}

void observer_init(struct observer *s) {
    *s = (struct observer){ .epoch = 1 };
}

static enum decision hold(struct observer *s, enum decision why) {
    s->clear_streak = 0;
    return why;
}

enum decision observer_step(struct observer *s, const struct observation *e) {
    if (!e || e->tick == 0 || e->epoch == 0 || e->seq == 0 ||
        e->tick > INT32_MAX || e->epoch > INT32_MAX || e->seq > INT32_MAX ||
        e->mm > INT32_MAX || (e->kind != EVENT_GAP && e->kind != EVENT_RESTART && e->kind != EVENT_SAMPLE) ||
        (e->kind != EVENT_SAMPLE && e->mm != 0)) return hold(s, HOLD_MALFORMED);
    if (e->tick <= s->tick) return hold(s, HOLD_STALE_TICK);
    if (e->kind == EVENT_RESTART) {
        if (e->epoch != s->epoch + 1U) return hold(s, HOLD_WRONG_EPOCH);
        s->epoch = e->epoch;
        s->seq = e->seq;
        s->tick = e->tick;
        return hold(s, HOLD_RESTART);
    }
    if (e->epoch != s->epoch) return hold(s, HOLD_WRONG_EPOCH);
    if (e->seq <= s->seq) return hold(s, HOLD_SEQUENCE);
    const int skipped = e->seq != s->seq + 1U;
    s->seq = e->seq;
    s->tick = e->tick;
    if (skipped) return hold(s, HOLD_SEQUENCE_GAP);
    if (e->kind == EVENT_GAP) return hold(s, HOLD_GAP);
    if (e->mm < 300U) return hold(s, HOLD_NEAR);
    if (s->clear_streak < 2U) ++s->clear_streak;
    return s->clear_streak == 2U ? REPLAY_CONTINUE : HOLD_RECOVERING;
}

const char *decision_reason(enum decision d) {
    switch (d) {
    case HOLD_MALFORMED: return "malformed";
    case HOLD_STALE_TICK: return "stale_tick";
    case HOLD_WRONG_EPOCH: return "wrong_epoch";
    case HOLD_SEQUENCE: return "stale_seq";
    case HOLD_SEQUENCE_GAP: return "seq_gap";
    case HOLD_RESTART: return "restart";
    case HOLD_GAP: return "gap";
    case HOLD_NEAR: return "near";
    case HOLD_RECOVERING: return "recovering";
    case REPLAY_CONTINUE: return "clear";
    }
    return "malformed";
}

const char *decision_label(enum decision d) {
    return d == REPLAY_CONTINUE ? "CONTINUE" : "HOLD";
}
