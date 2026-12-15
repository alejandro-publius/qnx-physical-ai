/* QNX Hub • scripted two-slot replay, C11. No files, devices or network.
 * O opens the next request and sends one pulse. C closes that request.
 * D receives one pulse in FIFO order. K checks it and releases the observer.
 * The logical request is retained by the test oracle only.
 */
#if defined(HUB_REQUIRE_QNX) && !defined(__QNXNTO__)
#error "HUB_REQUIRE_QNX requires a QNX target"
#endif
#ifdef __QNXNTO__
#ifndef _QNX_SOURCE
#define _QNX_SOURCE 1
#endif
#include <sys/neutrino.h>
#include <sys/utsname.h>
#include <unistd.h>
#endif
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef HUB_SOURCE
#define HUB_SOURCE "unbound"
#endif
#if defined(__x86_64__)
#define HUB_ARCH "x86_64"
#elif defined(__aarch64__)
#define HUB_ARCH "aarch64"
#else
#define HUB_ARCH "other"
#endif
typedef struct { int slot, generation; } token;

static int slot_only(int pending, token pulse, token active) {
    return pending && pulse.slot == active.slot;
}
static int repaired(int pending, token pulse, token active) {
    return pending && pulse.slot == active.slot
                   && pulse.generation == active.generation;
}

static void stop(const char *why) {
    fprintf(stderr, "Replay aborted at %s\n", why);
    exit(2);
}
#ifdef __QNXNTO__
static int channel, connection;
static void start(const char *id) {
    struct utsname info;
    if (uname(&info) < 0 || strcmp(info.sysname, "QNX")) stop("uname");
    channel = ChannelCreate(_NTO_CHF_PRIVATE | _NTO_CHF_FIXED_PRIORITY);
    if (channel < 0) stop("ChannelCreate");
    connection = ConnectAttach(0, 0, channel, _NTO_SIDE_CHANNEL, 0);
    if (connection < 0) stop("ConnectAttach");
    printf("HUB2 QNX %s %s %s %s %s\n", HUB_ARCH, info.release, info.machine, HUB_SOURCE, id);
}
static void send_one(token t) {
    if (MsgSendPulse(connection, 1, _PULSE_CODE_MINAVAIL + t.slot, t.generation) < 0)
        stop("MsgSendPulse");
}
static token receive_one(void) {
    struct _pulse p;
    if (MsgReceivePulse(channel, &p, sizeof p, NULL) < 0) stop("MsgReceivePulse");
    return (token){(int)p.code - _PULSE_CODE_MINAVAIL, (int)p.value.sival_int};
}
static void finish(void) {
    if (ConnectDetach(connection) < 0 || ChannelDestroy(channel) < 0) stop("cleanup");
}
#else
/* Deliberately separate host transport. */
static token fifo[3];
static int head, tail;
static void start(const char *id) {
    printf("HUB2 HOST %s - - %s %s\n", HUB_ARCH, HUB_SOURCE, id);
}
static void send_one(token t) {
    if (tail >= 3) stop("host queue full");
    fifo[tail++] = t;
}
static token receive_one(void) {
    if (head >= tail) stop("host queue empty");
    token t = fifo[head++];
    if (head == tail) head = tail = 0;
    return t;
}
static void finish(void) { if (tail) stop("host drain"); }
#endif

static int orders, bad, fixed_bad, required, kept;
static char word[13];
static void play(int n) {
    int generation[2] = {0}, pending = 0, issued = 0, delivered = 0;
    int failed = 0, repaired_failed = 0;
    token sent[3], active = {0,0}, held = {0,0};
    printf("ORDER %d %d %s\n", n, ++orders, word);
    for (int j = 0; word[j]; ++j) {
        switch (word[j]) {
        case 'O': {
            int slot = issued % 2;
            active = (token){slot, ++generation[slot]};
            sent[issued++] = active;
            pending = 1;
            send_one(active);
            break;
        }
        case 'C': pending = 0; break;
        case 'D': {
            token expected = sent[delivered++];
            held = receive_one();
            if (held.slot != expected.slot || held.generation != expected.generation)
                stop("unexpected payload or transport order");
            break;
        }
        case 'K': {
            /* The oracle uses the request ordinal, independent of slot and generation. */
            int want = pending && delivered == issued;
            int old = slot_only(pending, held, active);
            int now = repaired(pending, held, active);
            printf("K %d %d %d %d %d %d %d %d %d %d %d\n",
                   j+1, delivered+40, issued+40, pending, held.slot, held.generation,
                   active.slot, active.generation, want, old, now);
            failed |= old != want;
            repaired_failed |= now != want;
            required += want;
            kept += want && now;
            break;
        }
        default: stop("event");
        }
    }
    bad += failed;
    fixed_bad += repaired_failed;
}
/* Interleave the OC and DK strings, disallow receiving before sending. */
static void visit(int n, int sender, int observer) {
    int k = sender + observer;
    if (k == 4*n) {
        word[k] = 0;
        play(n);
        return;
    }
    if (sender < 2*n) {
        word[k] = sender % 2 ? 'C' : 'O';
        visit(n, sender+1, observer);
    }
    if (observer < 2*n && (observer % 2 || observer/2 < (sender+1)/2)) {
        word[k] = observer % 2 ? 'K' : 'D';
        visit(n, sender, observer+1);
    }
}
int main(int argc, char **argv) {
    if (argc > 2) stop("arguments");
    const char *id = argc == 2 ? argv[1] : "manual";
    if (!*id || strlen(id)>64 || strspn(id, "0123456789abcdefmanual") != strlen(id))
        stop("run id");
    start(id);
    for (int n=2; n<=3; ++n) {
        orders = bad = fixed_bad = required = kept = 0;
        visit(n, 0, 0);
        printf("SUMMARY %d %d %d %d %d %d\n", n, orders, bad, fixed_bad, required, kept);
        if (fixed_bad || required != kept || orders != (n==2 ? 22 : 211) || bad != (n==2 ? 0 : 25))
            stop("regression");
    }
    finish();
    puts("END");
    return fflush(stdout) == EOF ? 2 : 0;
}
