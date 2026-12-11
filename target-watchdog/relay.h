#ifndef PL_TIMED_RELAY_H
#define PL_TIMED_RELAY_H

#include "stream.h"
#include "watchdog.h"

enum relay_wake { RELAY_DONE, RELAY_ROW, RELAY_TIMEOUT, RELAY_CONTROL, RELAY_BAD_FRAME,
                  RELAY_PEER_LEFT, RELAY_RECEIVE_ERROR };
enum relay_source { RELAY_PRE_WAIT, RELAY_ARRIVAL, RELAY_RECEIVE_TIMEOUT, RELAY_OTHER_WAKE,
                    RELAY_BAD_WIRE, RELAY_DISCONNECT, RELAY_ACK_LOST };
enum relay_status { RELAY_OK, RELAY_BAD_CADENCE, RELAY_CLOCK_ERROR, RELAY_WAIT_ERROR, RELAY_TRACE_ERROR };

struct relay_io {
    bool (*read_clock)(void *arg, uint64_t *nanos);
    bool (*ready)(void *arg); /* Announce readiness only after clock and cadence validation. */
    /* With a deadline, the backend must be able to wake even if there is no sender. */
    enum relay_wake (*wait)(void *arg, const uint64_t *due_ns, char text[CSV_ROW_BYTES]);
    bool (*trace)(void *arg, enum relay_source source, const struct wd_receipt *receipt);
    /* For RELAY_ROW only, complete the one outstanding request. False means no ACK proof. */
    bool (*reply)(void *arg, const char reply[RECEIPT_BYTES]);
};

bool relay_clock_ns(intmax_t seconds, intmax_t nanoseconds, uint64_t *out);
enum relay_status relay_run(const struct relay_io *io, void *arg, uint64_t cadence_ns);
const char *relay_source_name(enum relay_source source);
const char *relay_status_name(enum relay_status status);

#endif
