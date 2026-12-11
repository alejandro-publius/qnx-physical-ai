#ifndef PL_WATCHDOG_H
#define PL_WATCHDOG_H

#include "observation.h"
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

enum wd_signal { WD_OBSERVATION, WD_SILENCE, WD_CLOCK_REGRESSION, WD_DEADLINE_OVERFLOW, WD_BAD_CONFIG };

struct wd_receipt {
    enum wd_signal signal;
    enum decision policy; /* Used only for WD_OBSERVATION. */
    uint64_t at_ns;       /* Logical time supplied by the caller. */
    uint64_t due_ns;      /* Defined only for WD_SILENCE; can differ from at_ns. */
    uint32_t tick, epoch, seq; /* Committed observation watermark, not attempted input. */
};

struct wd_result {
    size_t count;
    struct wd_receipt row[2]; /* At most one elapsed deadline, then at most one observation. */
};

struct watchdog {
    struct observer observer;
    uint64_t now_ns, cadence_ns, due_ns;
    bool configured, armed;
};

/*
 * Single-writer logical clock. Only one caller may manipulate the state.
 * Construct with wd_init before use; the caller owns the concrete layout but must
 * not change fields directly. Calls with equal time are ordered as invoked.
 * On false (zero cadence or overflow), wd_init leaves a disabled, HOLD-only state.
 */
bool wd_init(struct watchdog *w, uint64_t start_ns, uint64_t max_cadence_ns);
bool wd_next_deadline(const struct watchdog *w, uint64_t *out_ns);

/* Feed-independent scheduler call. Empty output is waiting, not CONTINUE. */
struct wd_result wd_advance(struct watchdog *w, uint64_t now_ns);

/*
 * Process time first, then apply the observation. An arrival at exactly the
 * deadline emits silence before the arrival receipt. NULL = malformed row.
 * Process both returned rows in order; expiry is consumed on this call.
 */
struct wd_result wd_observe(struct watchdog *w, uint64_t now_ns, const struct observation *e);

const char *wd_reason(const struct wd_receipt *receipt);
const char *wd_verdict(const struct wd_receipt *receipt);

#endif
