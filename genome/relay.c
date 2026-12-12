/* Synthetic counter relay. Only packet metadata and integer values cross the link. */
#if defined(__QNXNTO__) || defined(__QNX__)
#if defined(__QNX__) && (__QNX__ < 800 || __QNX__ >= 900)
#error This relay targets the QNX SDP 8 API
#endif
#define RELAY_QNX 1
#ifndef _QNX_SOURCE
#define _QNX_SOURCE 1
#endif
#elif defined(__APPLE__)
#define _DARWIN_C_SOURCE 1
#else
#define _POSIX_C_SOURCE 200809L
#endif

#include <inttypes.h>
#include <pthread.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>
#ifdef RELAY_QNX
#include <sys/neutrino.h>
#define TRANSPORT "qnx-msg"
#else
#include <poll.h>
#define TRANSPORT "posix-pipe"
#endif

enum { SLOTS = 384, MAX_PACKETS = 1024, PEER_TIMEOUT_MS = 750 };
enum verdict { ACCEPTED = 1, CORRUPT, DUPLICATE };

struct packet {
    uint32_t sequence, id, value, delay, crc;
};

struct reply {
    uint32_t sequence, id;
    enum verdict verdict;
};

struct relay {
    uint32_t count;
#ifdef RELAY_QNX
    int channel, connection;
#else
    int requests[2], replies[2];
#endif
};

static void require(bool ok, const char *message) {
    if (!ok) {
        fprintf(stderr, "relay: %s\n", message);
        exit(EXIT_FAILURE);
    }
}

/* A process deadline also covers incomplete stdin, blocked writes and join.
 * No stdio or thread cleanup can be safely performed by a signal handler. */
static void timeout(int signal_number) {
    (void)signal_number;
    _Exit(124);
}

static void start_watchdog(void) {
    struct sigaction action = {0};
    action.sa_handler = timeout;
    sigemptyset(&action.sa_mask);
    require(sigaction(SIGALRM, &action, NULL) == 0, "cannot set deadline");
    sigset_t signals;
    sigemptyset(&signals);
    sigaddset(&signals, SIGALRM);
    require(pthread_sigmask(SIG_UNBLOCK, &signals, NULL) == 0, "cannot enable deadline");
    alarm(3);
}

/* Canonical unsigned decimal with exactly one separator. Check each digit
 * against the field limit before the accumulator can overflow. */
static uint32_t number(uint32_t maximum, int separator) {
    int c = getchar();
    require(c >= '0' && c <= '9', "expected an unsigned decimal field");
    uint64_t value = 0;
    do {
        value = value * 10 + (unsigned)(c - '0');
        require(value <= maximum, "field out of range");
        c = getchar();
    } while (value != 0 && c >= '0' && c <= '9');
    require(c == separator, "invalid separator, leading zero or incomplete record");
    return (uint32_t)value;
}

/* Reflected IEEE CRC-32 over the decimal payload only, with no line ending. */
static uint32_t checksum(const struct packet *p) {
    char payload[32];
    int length = snprintf(payload, sizeof payload, "%" PRIu32 ":%" PRIu32 ":%" PRIu32,
                          p->id, p->value, p->delay);
    require(length > 0 && (size_t)length < sizeof payload, "invalid packet payload");
    uint32_t crc = UINT32_MAX;
    for (int i = 0; i < length; ++i) {
        crc ^= (unsigned char)payload[i];
        for (int bit = 0; bit < 8; ++bit)
            crc = (crc >> 1) ^ ((crc & 1) ? UINT32_C(0xedb88320) : 0);
    }
    return ~crc;
}

/* Only the worker owns the accepted-ID set. A bad copy cannot claim an ID. */
static struct reply inspect(const struct packet *p, bool seen[SLOTS]) {
    require(p->id < SLOTS, "invalid request ID");
    struct reply reply = {p->sequence, p->id, ACCEPTED};
    if (checksum(p) != p->crc) reply.verdict = CORRUPT;
    else if (seen[p->id]) reply.verdict = DUPLICATE;
    else seen[p->id] = true;
    return reply;
}

#ifdef RELAY_QNX
static void open_link(struct relay *relay) {
    relay->channel = ChannelCreate(_NTO_CHF_PRIVATE);
    require(relay->channel != -1, "ChannelCreate failed");
    relay->connection = ConnectAttach(0, 0, relay->channel, _NTO_SIDE_CHANNEL, 0);
    require(relay->connection != -1, "ConnectAttach failed");
}

static void close_link(const struct relay *relay) {
    require(ConnectDetach(relay->connection) == 0, "ConnectDetach failed");
    require(ChannelDestroy(relay->channel) == 0, "ChannelDestroy failed");
}

static void arm_timeout(uint32_t states) {
    const uint64_t limit = PEER_TIMEOUT_MS * UINT64_C(1000000);
    require(TimerTimeout(CLOCK_MONOTONIC, states, NULL, &limit, NULL) != -1,
            "TimerTimeout failed");
}

static void serve_one(const struct relay *relay, bool seen[SLOTS]) {
    union { struct packet packet; struct _pulse pulse; } request;
    struct _msg_info info;
    arm_timeout(_NTO_TIMEOUT_RECEIVE);
    rcvid_t id = MsgReceive(relay->channel, &request, sizeof request, &info);
    require(id > 0, "MsgReceive failed, timed out or returned a pulse");
    require((size_t)info.msglen == sizeof request.packet &&
            (size_t)info.srcmsglen == sizeof request.packet &&
            (size_t)info.dstmsglen == sizeof(struct reply), "invalid request or reply size");
    struct reply reply = inspect(&request.packet, seen);
    require(MsgReply(id, 0, &reply, sizeof reply) == 0, "MsgReply failed");
}

static struct reply exchange(const struct relay *relay, const struct packet *request) {
    struct reply reply = {0};
    arm_timeout(_NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY);
    long status = MsgSend(relay->connection, request, sizeof *request, &reply, sizeof reply);
    require(status == 0, "MsgSend timed out, failed or returned an error status");
    return reply;
}
#else
static void open_link(struct relay *relay) {
    require(pipe(relay->requests) == 0 && pipe(relay->replies) == 0, "cannot create pipes");
}

static void close_link(const struct relay *relay) {
    for (int end = 0; end < 2; ++end) {
        require(close(relay->requests[end]) == 0, "cannot close request pipe");
        require(close(relay->replies[end]) == 0, "cannot close reply pipe");
    }
}

/* Exactly one small, atomic write is outstanding on either pipe. */
static void send_frame(int fd, const void *data, size_t size) {
    require(write(fd, data, size) == (ssize_t)size, "incomplete pipe write");
}

static void receive_frame(int fd, void *data, size_t size) {
    struct pollfd waiting = {.fd = fd, .events = POLLIN};
    int ready = poll(&waiting, 1, PEER_TIMEOUT_MS);
    require(ready == 1 && (waiting.revents & POLLIN), "pipe receive timed out or failed");
    require(read(fd, data, size) == (ssize_t)size, "incomplete pipe read");
}

static void serve_one(const struct relay *relay, bool seen[SLOTS]) {
    struct packet request;
    receive_frame(relay->requests[0], &request, sizeof request);
    struct reply reply = inspect(&request, seen);
    send_frame(relay->replies[1], &reply, sizeof reply);
}

static struct reply exchange(const struct relay *relay, const struct packet *request) {
    struct reply reply;
    send_frame(relay->requests[1], request, sizeof *request);
    receive_frame(relay->replies[0], &reply, sizeof reply);
    return reply;
}
#endif

static void *worker(void *arg) {
    const struct relay *relay = arg;
    bool seen[SLOTS] = {false};
    for (uint32_t i = 0; i < relay->count; ++i) serve_one(relay, seen);
    return NULL;
}

static uint64_t now_ns(void) {
    struct timespec ts;
#ifdef __APPLE__
    const clockid_t clock_id = CLOCK_MONOTONIC_RAW;
#else
    const clockid_t clock_id = CLOCK_MONOTONIC;
#endif
    require(clock_gettime(clock_id, &ts) == 0, "clock_gettime failed");
    return (uint64_t)ts.tv_sec * UINT64_C(1000000000) + (uint64_t)ts.tv_nsec;
}

static int compare_ns(const void *a, const void *b) {
    uint64_t left = *(const uint64_t *)a, right = *(const uint64_t *)b;
    return (left > right) - (left < right);
}

int main(int argc, char **argv) {
    (void)argv;
    require(argc == 1, "expected a packet stream on standard input only");
    start_watchdog();
    uint32_t count = number(MAX_PACKETS, ' ');
    uint32_t budget = number(1000, '\n');
    require(count > 0 && budget > 0, "count and budget must be positive");
    static struct packet packets[MAX_PACKETS];
    for (uint32_t i = 0; i < count; ++i) {
        packets[i].sequence = i + 1;
        packets[i].id = number(SLOTS - 1, ' ');
        packets[i].value = number(UINT16_MAX, ' ');
        packets[i].delay = number(10000, ' ');
        packets[i].crc = number(UINT32_MAX, '\n');
    }
    require(getchar() == EOF && !ferror(stdin), "trailing input or read failure");

    alarm(10);
    struct relay relay = {.count = count};
    open_link(&relay);
    pthread_t thread;
    require(pthread_create(&thread, NULL, worker, &relay) == 0, "cannot start worker");
    static uint64_t times[MAX_PACKETS];
    unsigned accepted = 0, corrupt = 0, duplicates = 0, late = 0, reordered = 0;
    uint32_t highest = 0;
    for (uint32_t i = 0; i < count; ++i) {
        const struct packet *packet = &packets[i];
        uint64_t start = now_ns();
        struct reply reply = exchange(&relay, packet);
        uint64_t end = now_ns();
        require(end >= start, "monotonic clock regressed");
        times[i] = end - start;
        require(reply.sequence == packet->sequence && reply.id == packet->id,
                "unexpected reply identity");
        switch (reply.verdict) {
            case CORRUPT: ++corrupt; break;
            case DUPLICATE: ++duplicates; break;
            case ACCEPTED:
                ++accepted;
                /* Virtual delay describes this packet. It never drives a sleep. */
                if (packet->delay > budget) ++late;
                if (packet->id < highest) ++reordered;
                else highest = packet->id;
                break;
            default: require(false, "invalid reply status");
        }
    }
    require(pthread_join(thread, NULL) == 0, "cannot join worker");
    close_link(&relay);
    require(accepted <= SLOTS && accepted + corrupt + duplicates == count, "inconsistent totals");

    /* Nearest rank over all exchanges, including rejected packets. */
    qsort(times, count, sizeof times[0], compare_ns);
    printf("{\"transport\":\"%s\",\"count\":%" PRIu32 ",\"accepted\":%u,\"missing\":%u,"
           "\"corrupt\":%u,\"duplicates\":%u,\"late\":%u,\"reordered\":%u,"
           "\"p50Ns\":%" PRIu64 ",\"p99Ns\":%" PRIu64 ",\"maxNs\":%" PRIu64 "}\n",
           TRANSPORT, count, accepted, SLOTS - accepted, corrupt, duplicates, late, reordered,
           times[(50 * count - 1) / 100], times[(99 * count - 1) / 100], times[count - 1]);
    require(fflush(stdout) == 0 && !ferror(stdout), "cannot write report");
    alarm(0);
    return EXIT_SUCCESS;
}
