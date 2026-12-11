/* QNX OS 8 adapter. Reuses the unmodified parcel-qnx feed client; no actuator interface. */
#include "relay.h"
#include <errno.h>
#include <inttypes.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <sys/dispatch.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>

/* Must match native/parcel_qnx.c's local v1 wire. Do not load both servers at once. */
#define PARCEL_ENDPOINT "parcel-replay-v1"
enum { PARCEL_ROW_MESSAGE = _IO_MAX + 39, PARCEL_WIRE_VERSION = 1 };
struct request {
    uint16_t type, version, bytes, reserved;
    char text[CSV_ROW_BYTES];
};
_Static_assert(sizeof(struct request) == 8U + CSV_ROW_BYTES, "v1 fixed frame");
union incoming { struct _pulse pulse; struct request row; };

struct guest { int chid; rcvid_t pending; };

static bool now_mono(void *arg, uint64_t *out) {
    (void)arg;
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) < 0) return false;
    return relay_clock_ns((intmax_t)ts.tv_sec, (intmax_t)ts.tv_nsec, out);
}

static enum relay_wake pulse(const struct _pulse *p) {
    if (p->code == _PULSE_CODE_DISCONNECT) {
        (void)ConnectDetach(p->scoid);
        return RELAY_PEER_LEFT;
    }
    if (p->code == _PULSE_CODE_UNBLOCK) {
        const rcvid_t id = (rcvid_t)p->value.sival_long;
        struct _msg_info meta;
        if (MsgInfo(id, &meta) == 0 && (meta.flags & _NTO_MI_UNBLOCK_REQ))
            (void)MsgError(id, EINTR);
    }
    return RELAY_CONTROL;
}

static enum relay_wake native_wait(void *arg, const uint64_t *due_ns, char out[CSV_ROW_BYTES]) {
    struct guest *g = arg;
    struct _msg_info meta;
    union incoming in = {0};
    if (due_ns && TimerTimeout(CLOCK_MONOTONIC, TIMER_ABSTIME | _NTO_TIMEOUT_RECEIVE,
                               NULL, due_ns, NULL) < 0) {
        perror("parcel-qnx-watchdog: arm receive"); return RELAY_RECEIVE_ERROR;
    }
    /* No clock read, I/O, or other syscall between the one-shot arm and MsgReceive. */
    rcvid_t id = MsgReceive(g->chid, &in, sizeof(in), &meta);
    if (id < 0) {
        if (errno == ETIMEDOUT && due_ns) return RELAY_TIMEOUT;
        if (errno == EINTR) return RELAY_CONTROL;
        perror("parcel-qnx-watchdog: MsgReceive"); return RELAY_RECEIVE_ERROR;
    }
    if (id == 0) return pulse(&in.pulse);
    if (meta.msglen < 2 || in.row.type != PARCEL_ROW_MESSAGE) {
        (void)MsgError(id, ENOSYS);
        return RELAY_CONTROL;
    }
    if (meta.msglen != (int)sizeof(in.row) || meta.srcmsglen != (int)sizeof(in.row) ||
        meta.dstmsglen < RECEIPT_BYTES || in.row.version != PARCEL_WIRE_VERSION ||
        in.row.reserved || in.row.bytes >= CSV_ROW_BYTES ||
        in.row.text[in.row.bytes] != '\0' || memchr(in.row.text, '\0', in.row.bytes)) {
        (void)MsgError(id, EINVAL);
        return RELAY_BAD_FRAME;
    }
    memcpy(out, in.row.text, in.row.bytes + 1U);
    g->pending = id;
    return RELAY_ROW;
}

static bool native_reply(void *arg, const char reply[RECEIPT_BYTES]) {
    struct guest *g = arg;
    const rcvid_t id = g->pending;
    g->pending = 0;
    return MsgReply(id, 0, reply, RECEIPT_BYTES) == 0;
}

static bool audit(void *arg, enum relay_source source, const struct wd_receipt *r) {
    (void)arg;
    if (printf("%" PRIu64 ",", r->at_ns) < 0) return false;
    if (r->signal == WD_SILENCE && printf("%" PRIu64, r->due_ns) < 0) return false;
    return printf(",%s,%" PRIu32 ",%" PRIu32 ",%" PRIu32 ",%s,%s\n",
                  relay_source_name(source), r->tick, r->epoch, r->seq,
                  wd_verdict(r), wd_reason(r)) >= 0 && fflush(stdout) == 0;
}

static bool ready(void *arg) {
    (void)arg;
    if (puts("at_ns,due_ns,source,last_tick,epoch,last_seq,verdict,reason") == EOF ||
        fflush(stdout) != 0) return false;
    return fputs("parcel-replay-v1 watchdog ready\n", stderr) != EOF && fflush(stderr) == 0;
}

static bool cadence_arg(const char *s, uint64_t *ns) {
    const size_t n = strspn(s, "0123456789");
    if (n == 0 || n > 20 || s[n] != '\0') return false;
    errno = 0;
    const uintmax_t v = strtoumax(s, NULL, 10);
    if (errno || v == 0) return false;
#if UINTMAX_MAX > UINT64_MAX
    if (v > UINT64_MAX) return false;
#endif
    *ns = (uint64_t)v;
    return true;
}

int main(int argc, char **argv) {
    uint64_t cadence;
    if (argc != 2 || !cadence_arg(argv[1], &cadence)) {
        fputs("usage: parcel-qnx-watchdog positive_cadence_ns > built-in-trace.csv\n", stderr);
        return EXIT_FAILURE;
    }
    name_attach_t *name = name_attach(NULL, PARCEL_ENDPOINT, 0);
    if (!name) { perror("parcel-qnx-watchdog: name_attach"); return EXIT_FAILURE; }
    struct guest guest = { .chid = name->chid };
    const struct relay_io driver = { now_mono, ready, native_wait, audit, native_reply };
    const enum relay_status status = relay_run(&driver, &guest, cadence);
    if (guest.pending > 0) (void)MsgError(guest.pending, EIO);
    if (name_detach(name, 0) < 0) { perror("parcel-qnx-watchdog: name_detach"); return EXIT_FAILURE; }
    if (status != RELAY_OK) fprintf(stderr, "parcel-qnx-watchdog: %s\n", relay_status_name(status));
    return status == RELAY_OK ? EXIT_SUCCESS : EXIT_FAILURE;
}
