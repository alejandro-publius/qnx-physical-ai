#include "relay.h"

#include <inttypes.h>
#include <string.h>

bool relay_clock_ns(intmax_t s, intmax_t ns, uint64_t *out) {
    const uint64_t billion = UINT64_C(1000000000);
    if (s < 0 || ns < 0 || (uintmax_t)ns >= billion ||
        (uintmax_t)s > (UINT64_MAX - (uint64_t)ns) / billion) return false;
    *out = (uint64_t)s * billion + (uint64_t)ns;
    return true;
}

static enum relay_status publish(const struct relay_io *io, void *arg, enum relay_source source,
                                 const struct wd_result *result) {
    enum relay_status status = RELAY_OK;
    for (size_t i = 0; i < result->count; ++i) {
        const struct wd_receipt *r = &result->row[i];
        if (!io->trace(arg, source, r)) return RELAY_TRACE_ERROR;
        if (r->signal == WD_CLOCK_REGRESSION) status = RELAY_CLOCK_ERROR;
    }
    return status;
}

static enum relay_status row(const struct relay_io *io, void *arg, struct watchdog *w,
                             uint64_t now, const char text[CSV_ROW_BYTES]) {
    struct observation v = {0};
    const bool valid = memchr(text, 0, CSV_ROW_BYTES) && observation_parse(text, &v);
    const struct wd_result result = wd_observe(w, now, valid ? &v : NULL);
    const enum relay_status status = publish(io, arg, RELAY_ARRIVAL, &result);
    if (status != RELAY_OK) return status;

    /* The trace uses committed watermarks. The wire reply still echoes the submitted identity. */
    const struct wd_receipt *current = &result.row[result.count - 1U];
    char reply[RECEIPT_BYTES] = {0};
    (void)snprintf(reply, sizeof(reply), "%" PRIu32 ",%" PRIu32 ",%" PRIu32 ",%s,%s",
                   v.tick, v.epoch, v.seq, wd_verdict(current), wd_reason(current));
    if (io->reply(arg, reply)) return RELAY_OK;

    /* Do not silently free a streak after losing reply; record an explicit transport HOLD. */
    const struct wd_result lost = wd_observe(w, now, NULL);
    return publish(io, arg, RELAY_ACK_LOST, &lost);
}

enum relay_status relay_run(const struct relay_io *io, void *arg, uint64_t cadence_ns) {
    struct watchdog w;
    uint64_t now;
    if (!io->read_clock(arg, &now)) return RELAY_CLOCK_ERROR;
    if (!wd_init(&w, now, cadence_ns)) return RELAY_BAD_CADENCE;
    if (!io->ready(arg)) return RELAY_TRACE_ERROR;
    for (;;) {
        if (!io->read_clock(arg, &now)) return RELAY_CLOCK_ERROR;
        struct wd_result note = wd_advance(&w, now);
        enum relay_status reason = publish(io, arg, RELAY_PRE_WAIT, &note);
        if (reason != RELAY_OK) return reason;
        char buf[CSV_ROW_BYTES] = {0};
        uint64_t due;
        const bool armed = wd_next_deadline(&w, &due);
        const enum relay_wake why = io->wait(arg, armed ? &due : NULL, buf);
        if (why == RELAY_DONE) return RELAY_OK;
        if (why == RELAY_RECEIVE_ERROR) return RELAY_WAIT_ERROR;
        if (!io->read_clock(arg, &now)) return RELAY_CLOCK_ERROR;
        switch (why) {
        case RELAY_ROW:
            reason = row(io, arg, &w, now, buf);
            break;
        case RELAY_TIMEOUT:
        case RELAY_CONTROL:
            note = wd_advance(&w, now);
            reason = publish(io, arg, why == RELAY_TIMEOUT ? RELAY_RECEIVE_TIMEOUT : RELAY_OTHER_WAKE, &note);
            break;
        case RELAY_BAD_FRAME:
        case RELAY_PEER_LEFT:
            note = wd_observe(&w, now, NULL);
            reason = publish(io, arg, why == RELAY_BAD_FRAME ? RELAY_BAD_WIRE : RELAY_DISCONNECT, &note);
            break;
        default:
            return RELAY_WAIT_ERROR;
        }
        if (reason != RELAY_OK) return reason;
    }
}

const char *relay_source_name(enum relay_source source) {
    switch (source) {
    case RELAY_PRE_WAIT: return "before_wait";
    case RELAY_ARRIVAL: return "arrival";
    case RELAY_RECEIVE_TIMEOUT: return "receive_timeout";
    case RELAY_OTHER_WAKE: return "control_wake";
    case RELAY_BAD_WIRE: return "invalid_frame";
    case RELAY_DISCONNECT: return "peer_left";
    case RELAY_ACK_LOST: return "reply_lost";
    }
    return "invalid";
}

const char *relay_status_name(enum relay_status status) {
    switch (status) {
    case RELAY_OK: return "complete";
    case RELAY_BAD_CADENCE: return "unrepresentable watchdog cadence";
    case RELAY_CLOCK_ERROR: return "monotonic read failed or regressed";
    case RELAY_WAIT_ERROR: return "receive failed";
    case RELAY_TRACE_ERROR: return "receipt trace write failed";
    }
    return "unrecognized relay status";
}
