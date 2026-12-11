/*
 * QNX OS 8 only. "serve" owns the pure observation state; "feed" submits
 * synthetic CSV rows over local synchronous message passing. No actuators,
 * devices, network ports, scheduling policy change or motor commands.
 */
#include "stream.h"

#include <errno.h>
#include <inttypes.h>
#include <signal.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <sys/dispatch.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>

#define LOCAL_NAME "parcel-replay-v1"
enum { ROW_MESSAGE = _IO_MAX + 39, WIRE_VERSION = 1 };

struct row_request {
    uint16_t type, version, bytes, reserved;
    char text[CSV_ROW_BYTES];
};

union incoming {
    struct _pulse pulse;
    struct row_request row;
};

static volatile sig_atomic_t closing;
static void on_stop(int signo) {
    (void)signo;
    closing = 1;
}

static void pulse_event(const struct _pulse *pulse, struct observer *state) {
    if (pulse->code == _PULSE_CODE_DISCONNECT) {
        /* Require two new clear samples even after a client transport loss. */
        (void)observer_step(state, NULL);
        (void)ConnectDetach(pulse->scoid);
    } else if (pulse->code == _PULSE_CODE_UNBLOCK) {
        /* Do not reply to an old unblock for an already recycled receive ID. */
        struct _msg_info info;
        const rcvid_t id = (rcvid_t)pulse->value.sival_long; /* QNX 8 receive IDs are 64-bit. */
        if (MsgInfo(id, &info) == 0 && (info.flags & _NTO_MI_UNBLOCK_REQ))
            (void)MsgError(id, EINTR);
    }
}

static int serve(void) {
    struct sigaction action = {0};
    action.sa_handler = on_stop;
    sigemptyset(&action.sa_mask);
    if (sigaction(SIGINT, &action, NULL) || sigaction(SIGTERM, &action, NULL)) {
        perror("parcel-qnx: sigaction"); return EXIT_FAILURE;
    }
    name_attach_t *name = name_attach(NULL, LOCAL_NAME, 0);
    if (!name) { perror("parcel-qnx: name_attach"); return EXIT_FAILURE; }
    struct observer state;
    observer_init(&state);
    int status = EXIT_SUCCESS;
    fputs("parcel-replay-v1 ready\n", stderr);
    (void)fflush(stderr);

    while (!closing) {
        union incoming in = {0};
        struct _msg_info meta;
        rcvid_t id = MsgReceive(name->chid, &in, sizeof(in), &meta);
        if (id < 0) {
            if (errno == EINTR) continue;
            perror("parcel-qnx: MsgReceive"); status = EXIT_FAILURE; break;
        }
        if (id == 0) { pulse_event(&in.pulse, &state); continue; }
        if (meta.msglen < 2 || in.row.type != ROW_MESSAGE) {
            (void)MsgError(id, ENOSYS); continue;
        }
        /* Only recognized, complete frames from the selected lab feed count as rows. */
        if (meta.msglen != (int)sizeof(in.row) || meta.srcmsglen != (int)sizeof(in.row) ||
            meta.dstmsglen < RECEIPT_BYTES ||
            in.row.version != WIRE_VERSION || in.row.reserved ||
            in.row.bytes >= CSV_ROW_BYTES || in.row.text[in.row.bytes] != '\0' ||
            memchr(in.row.text, '\0', in.row.bytes)) {
            (void)observer_step(&state, NULL);
            (void)MsgError(id, EINVAL); continue;
        }
        char receipt[RECEIPT_BYTES] = {0};
        format_receipt(&state, in.row.text, receipt);
        if (MsgReply(id, 0, receipt, sizeof(receipt)) < 0) {
            /* A lost acknowledgement is never retried as a fresh observation. */
            (void)observer_step(&state, NULL);
        }
    }
    if (name_detach(name, 0) < 0) { perror("parcel-qnx: name_detach"); return EXIT_FAILURE; }
    return status;
}

struct feed {
    int coid, profile;
    uint64_t rows;
};

static int submit_row(void *arg, const char *text) {
    struct feed *f = arg;
    struct row_request req = { .type = ROW_MESSAGE, .version = WIRE_VERSION };
    const size_t n = strlen(text);
    if (n >= sizeof(req.text)) { errno = EINVAL; return -1; }
    req.bytes = (uint16_t)n;
    memcpy(req.text, text, n + 1);
    char reply[RECEIPT_BYTES];
    memset(reply, 0xff, sizeof(reply));
    struct timespec before, after;
    if (f->profile && clock_gettime(CLOCK_MONOTONIC, &before)) return -1;
    const uint64_t timeout_ns = UINT64_C(2000000000);
    struct sigevent timeout_event = {0};
    timeout_event.sigev_notify = SIGEV_UNBLOCK;
    if (TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY,
                     &timeout_event, &timeout_ns, NULL) < 0) return -1;
    if (MsgSend(f->coid, &req, sizeof(req), reply, sizeof(reply)) < 0) return -1;
    if (f->profile && clock_gettime(CLOCK_MONOTONIC, &after)) return -1;
    if (!memchr(reply, 0, sizeof(reply))) { errno = EPROTO; return -1; }
    if (fprintf(stdout, "%s\n", reply) < 0) return -1;
    f->rows++;
    if (f->profile) {
        int64_t elapsed_ns = (int64_t)(after.tv_sec - before.tv_sec) * INT64_C(1000000000)
            + (int64_t)after.tv_nsec - (int64_t)before.tv_nsec;
        if (fprintf(stderr, "%" PRIu64 ",%" PRId64 "\n", f->rows, elapsed_ns) < 0) return -1;
    }
    return 0;
}

static int feed(int profile) {
    struct feed f = { .coid = name_open(LOCAL_NAME, 0), .profile = profile };
    if (f.coid < 0) { perror("parcel-qnx: start serve first; name_open"); return EXIT_FAILURE; }
    if (profile) fputs("record,roundtrip_ns\n", stderr);
    int status = csv_drive(stdin, stdout, submit_row, &f);
    if (status != 0) perror("parcel-qnx: replay aborted; no result for failed send");
    if (name_close(f.coid) < 0) { perror("parcel-qnx: name_close"); status = -1; }
    return status ? EXIT_FAILURE : EXIT_SUCCESS;
}

int main(int argc, char **argv) {
    if (argc == 2 && !strcmp(argv[1], "serve")) return serve();
    if (argc == 2 && !strcmp(argv[1], "feed")) return feed(0);
    if (argc == 3 && !strcmp(argv[1], "feed") && !strcmp(argv[2], "--timings")) return feed(1);
    fputs("usage: parcel-qnx serve | feed [--timings] < synthetic-events.csv\n", stderr);
    return EXIT_FAILURE;
}
