#ifndef PL_OBSERVATION_H
#define PL_OBSERVATION_H

#include <stdint.h>

/* One synthetic feed, deliberately with no actuator interface. */
enum event_kind { EVENT_SAMPLE, EVENT_GAP, EVENT_RESTART };
enum decision {
    HOLD_MALFORMED, HOLD_STALE_TICK, HOLD_WRONG_EPOCH, HOLD_SEQUENCE,
    HOLD_SEQUENCE_GAP, HOLD_RESTART, HOLD_GAP, HOLD_NEAR, HOLD_RECOVERING,
    REPLAY_CONTINUE
};

struct observation {
    uint32_t tick, epoch, seq;
    enum event_kind kind;
    uint32_t mm;
};

struct observer {
    uint32_t tick, epoch, seq;
    unsigned clear_streak;
};

void observer_init(struct observer *state);
/* Input has no terminator except the C string terminator (strip CR/LF before this call). */
int observation_parse(const char *row, struct observation *event);
enum decision observer_step(struct observer *state, const struct observation *event);
const char *decision_reason(enum decision decision);
const char *decision_label(enum decision decision);

#endif
