/* One process per replay. Only the receiver thread touches the display. */
#ifdef __QNX__
#if __QNX__ < 800 || __QNX__ >= 900
#error QNX Hub requires QNX SDP 8
#endif
#ifndef _QNX_SOURCE
#define _QNX_SOURCE 1
#endif
#else
#define _POSIX_C_SOURCE 200809L
#endif

#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#ifdef __QNX__
#include <sys/neutrino.h>
#endif

struct update { unsigned generation, sequence, value; };
static unsigned display(struct update incoming, bool legacy);

/* On any failed transaction, terminate both threads before publishing results. */
static void require(bool ok, const char *what) {
    if (!ok) {
        fprintf(stderr, "Replay failed: %s\n", what);
        exit(EXIT_FAILURE);
    }
}

/* Canonical decimal fields with exact separators. Check bounds on each digit
 * so even a hostile decimal cannot overflow an unsigned integer. */
static unsigned field(unsigned min, unsigned max, int separator) {
    int c = getchar();
    unsigned n = 0;
    do {
        require(c >= '0' && c <= '9', "expected a decimal field");
        n = 10 * n + (unsigned)(c - '0');
        require(n <= max, "field too large");
        c = getchar();
    } while (n && c != separator);
    require(n >= min && c == separator, "bad field or separator");
    return n;
}

struct link_state {
    unsigned count;
    bool legacy;
#ifdef __QNX__
    int channel;
#else
    int updates[2], replies[2];
#endif
};

#ifdef __QNX__
static void timeout_for(uint32_t states) {
    const uint64_t ns = UINT64_C(2000000000);
    require(TimerTimeout(CLOCK_MONOTONIC, states, NULL, &ns, NULL) != -1, "TimerTimeout");
}
#endif

static void *receive_updates(void *arg) {
    const struct link_state *link = arg;
    for (unsigned i = 0; i < link->count; ++i) {
#ifdef __QNX__
        union { struct update event; struct _pulse pulse; } request;
        timeout_for(_NTO_TIMEOUT_RECEIVE);
        rcvid_t id = MsgReceive(link->channel, &request, sizeof request, NULL);
        require(id > 0, "MsgReceive failed or unexpected pulse");
        unsigned value = display(request.event, link->legacy);
        require(MsgReply(id, 0, &value, sizeof value) == 0, "MsgReply");
#else
        struct update event;
        require(read(link->updates[0], &event, sizeof event) == sizeof event, "read update");
        unsigned value = display(event, link->legacy);
        require(write(link->replies[1], &value, sizeof value) == sizeof value, "write reply");
#endif
    }
    return NULL;
}

int main(int argc, char **argv) {
    alarm(15);
    require(argc == 3 && (!strcmp(argv[2], "legacy") || !strcmp(argv[2], "fixed")), "bad mode");
    enum { LIMIT = 64 };
    struct update events[LIMIT];
    unsigned replies[LIMIT];
    struct link_state link = {.count = field(1, LIMIT, '\n'), .legacy = !strcmp(argv[2], "legacy")};
    for (unsigned i = 0; i < link.count; ++i) {
        events[i].generation = field(1, 999, ' ');
        events[i].sequence = field(1, 999, ' ');
        events[i].value = field(0, 99, '\n');
    }
    require(getchar() == EOF && !ferror(stdin), "trailing data or incomplete input");

#ifdef __QNX__
    require(!strcmp(argv[1], "x86_64") || !strcmp(argv[1], "aarch64le"), "expected native target");
    link.channel = ChannelCreate(_NTO_CHF_PRIVATE);
    require(link.channel != -1, "ChannelCreate");
    int client = ConnectAttach(0, 0, link.channel, _NTO_SIDE_CHANNEL, 0);
    require(client != -1, "ConnectAttach");
#else
    require(!strcmp(argv[1], "host"), "native target requires the QNX build");
    require(pipe(link.updates) == 0 && pipe(link.replies) == 0, "pipe");
#endif
    pthread_t receiver;
    require(pthread_create(&receiver, NULL, receive_updates, &link) == 0, "create receiver");
    for (unsigned i = 0; i < link.count; ++i) {
#ifdef __QNX__
        timeout_for(_NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY);
        require(MsgSend(client, &events[i], sizeof events[i], &replies[i], sizeof replies[i]) == 0,
                "MsgSend");
#else
        require(write(link.updates[1], &events[i], sizeof events[i]) == sizeof events[i], "write update");
        require(read(link.replies[0], &replies[i], sizeof replies[i]) == sizeof replies[i], "read reply");
#endif
    }
    require(pthread_join(receiver, NULL) == 0, "join receiver");
#ifdef __QNX__
    require(ConnectDetach(client) == 0 && ChannelDestroy(link.channel) == 0, "close channel");
#else
    for (unsigned i = 0; i < 2; ++i)
        require(close(link.updates[i]) == 0 && close(link.replies[i]) == 0, "close pipes");
#endif
    for (unsigned i = 0; i < link.count; ++i) printf("%u\n", replies[i]);
    require(fflush(stdout) == 0 && !ferror(stdout), "write results");
    return 0;
}
