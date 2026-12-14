/* QNX Hub's fixed probe set. No command strings or runtime-loaded probes. */
#ifdef __QNX__
#if __QNX__ < 800 || __QNX__ >= 900
#error QNX Hub requires the QNX SDP 8 API
#endif
#ifndef _QNX_SOURCE
#define _QNX_SOURCE 1
#endif
#elif defined(__APPLE__)
#define _DARWIN_C_SOURCE 1
#else
#define _POSIX_C_SOURCE 200809L
#endif

#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <limits.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/utsname.h>
#include <time.h>
#include <unistd.h>
#ifdef __QNX__
#include <sys/neutrino.h>
#endif

enum { MIN_SAMPLES = 20, MAX_SAMPLES = 5000 };

/* A mismatch with complete timings is a failed check. If we cannot collect
 * every sample, exit before emitting any report. The process owns all handles. */
static void require(bool ok, const char *message) {
    if (!ok) {
        fprintf(stderr, "QNX Hub: %s\n", message);
        exit(EXIT_FAILURE);
    }
}

static void check_sys(bool ok, const char *operation) {
    if (!ok) {
        perror(operation);
        exit(EXIT_FAILURE);
    }
}

static void check_thread(int error, const char *operation) {
    if (error) {
        errno = error;
        check_sys(false, operation);
    }
}

static uint64_t now_ns(void) {
#ifdef __APPLE__
    /* CLOCK_MONOTONIC on macOS can quantize short intervals to microseconds. */
    const clockid_t source = CLOCK_MONOTONIC_RAW;
#else
    const clockid_t source = CLOCK_MONOTONIC;
#endif
    struct timespec ts;
    check_sys(clock_gettime(source, &ts) == 0, "clock_gettime");
    return (uint64_t)ts.tv_sec * UINT64_C(1000000000) + (uint64_t)ts.tv_nsec;
}

static uint64_t elapsed(uint64_t start, uint64_t end) {
    require(end >= start, "Monotonic clock went backwards during measurement.");
    require(end - start <= UINT64_C(9007199254740991), "Interval exceeds JSON integer precision.");
    return end - start; /* Preserve zeros at the platform clock's resolution. */
}

static bool probe_clock(uint64_t *ns, int count) {
    uint64_t previous = now_ns();
    bool ok = true;
    for (int i = 0; i < count; ++i) {
        uint64_t start = now_ns();
        uint64_t end = now_ns();
        ns[i] = elapsed(start, end);
        if (start < previous) ok = false;
        previous = end;
    }
    return ok;
}

static bool probe_mutex(uint64_t *ns, int count) {
    pthread_mutex_t lock;
    check_thread(pthread_mutex_init(&lock, NULL), "pthread_mutex_init");
    volatile int counter = 0;
    bool ok = true;
    for (int i = 0; i < count; ++i) {
        uint64_t start = now_ns();
        check_thread(pthread_mutex_lock(&lock), "pthread_mutex_lock");
        ++counter;
        check_thread(pthread_mutex_unlock(&lock), "pthread_mutex_unlock");
        ns[i] = elapsed(start, now_ns());
        if (counter != i + 1) ok = false;
    }
    check_thread(pthread_mutex_destroy(&lock), "pthread_mutex_destroy");
    return ok;
}

static void check_transfer(ssize_t size, const char *operation) {
    check_sys(size >= 0, operation);
    require((size_t)size == sizeof(uint32_t), "Incomplete pipe transfer.");
}

static bool probe_pipe(uint64_t *ns, int count) {
    int fd[2];
    check_sys(pipe(fd) == 0, "pipe");
    bool ok = true;
    for (int i = 0; i < count; ++i) {
        uint32_t token = (uint32_t)i + 1, received = 0;
        uint64_t start = now_ns();
        check_transfer(write(fd[1], &token, sizeof token), "pipe write");
        check_transfer(read(fd[0], &received, sizeof received), "pipe read");
        ns[i] = elapsed(start, now_ns());
        if (received != token) ok = false;
    }
    check_sys(close(fd[1]) == 0, "close pipe writer");
    check_sys(close(fd[0]) == 0, "close pipe reader");
    return ok;
}

static int open_shm(void) {
#ifdef __QNX__
    int fd = shm_open(SHM_ANON, O_RDWR, 0600);
    check_sys(fd >= 0, "shm_open");
#else
    /* Host sandboxes can prohibit named shared memory. Back both MAP_SHARED
     * mappings with one private, immediately unlinked temporary file. */
    const char *dir = getenv("TMPDIR");
    char name[PATH_MAX];
    int len = snprintf(name, sizeof name, "%s/qnxhub.XXXXXX", dir && *dir ? dir : "/tmp");
    require(len > 0 && (size_t)len < sizeof name, "Temporary directory path is too long.");
    int fd = mkstemp(name);
    check_sys(fd >= 0, "mkstemp");
    check_sys(unlink(name) == 0, "unlink shared memory backing file");
#endif
    return fd;
}

static bool probe_shm(uint64_t *ns, int count) {
    long page = sysconf(_SC_PAGESIZE);
    require(page >= (long)sizeof(uint32_t), "Cannot determine the memory page size.");
    const size_t size = (size_t)page;
    int fd = open_shm();
    check_sys(ftruncate(fd, (off_t)size) == 0, "ftruncate");
    void *rw = mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    check_sys(rw != MAP_FAILED, "mmap writer");
    void *ro = mmap(NULL, size, PROT_READ, MAP_SHARED, fd, 0);
    check_sys(ro != MAP_FAILED, "mmap reader");
    check_sys(close(fd) == 0, "close shared memory");

    /* Two distinct views of the same object. Touch both before timing. */
    volatile uint32_t *writer = rw;
    const volatile uint32_t *reader = ro;
    *writer = UINT32_MAX;
    bool ok = *reader == UINT32_MAX;
    for (int i = 0; i < count; ++i) {
        uint32_t token = (uint32_t)i + 1;
        uint64_t start = now_ns();
        *writer = token;
        uint32_t received = *reader;
        ns[i] = elapsed(start, now_ns());
        if (received != token) ok = false;
    }
    check_sys(munmap(ro, size) == 0, "munmap reader");
    check_sys(munmap(rw, size) == 0, "munmap writer");
    return ok;
}

#ifdef __QNX__
struct channel {
    int chid, coid;
};

static struct channel open_channel(void) {
    int chid = ChannelCreate(_NTO_CHF_PRIVATE);
    check_sys(chid != -1, "ChannelCreate");
    int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    check_sys(coid != -1, "ConnectAttach");
    return (struct channel){chid, coid};
}

static void close_channel(struct channel channel) {
    check_sys(ConnectDetach(channel.coid) == 0, "ConnectDetach");
    check_sys(ChannelDestroy(channel.chid) == 0, "ChannelDestroy");
}

struct server {
    int chid, count;
};

static void *reply_loop(void *arg) {
    const struct server *server = arg;
    for (int i = 0; i < server->count; ++i) {
        /* MsgReceive requires enough space for a pulse even for tiny messages. */
        union { uint32_t token; struct _pulse pulse; } request = {0};
        rcvid_t id = MsgReceive(server->chid, &request, sizeof request, NULL);
        check_sys(id != -1, "MsgReceive");
        require(id != 0, "Unexpected pulse on the private IPC channel.");
        uint32_t reply = ~request.token;
        check_sys(MsgReply(id, 0, &reply, sizeof reply) == 0, "MsgReply");
    }
    return NULL;
}

/* The next kernel call consumes TimerTimeout. Its cost is included in each
 * native transaction, and a stalled peer cannot leave the client blocked. */
static void arm_timeout(uint32_t states) {
    const uint64_t limit_ns = UINT64_C(750000000);
    check_sys(TimerTimeout(CLOCK_MONOTONIC, states, NULL, &limit_ns, NULL) != -1,
              "TimerTimeout");
}

static bool probe_ipc(uint64_t *ns, int count) {
    struct channel channel = open_channel();
    struct server server = {channel.chid, count};
    pthread_t worker;
    check_thread(pthread_create(&worker, NULL, reply_loop, &server), "pthread_create");
    bool ok = true;
    for (int i = 0; i < count; ++i) {
        uint32_t token = (uint32_t)i + 1, reply = 0;
        uint64_t start = now_ns();
        arm_timeout(_NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY);
        long status = MsgSend(channel.coid, &token, sizeof token, &reply, sizeof reply);
        check_sys(status != -1, "MsgSend");
        ns[i] = elapsed(start, now_ns());
        if (status != 0 || reply != ~token) ok = false;
    }
    check_thread(pthread_join(worker, NULL), "pthread_join");
    close_channel(channel);
    return ok;
}

static bool probe_pulse(uint64_t *ns, int count) {
    struct channel channel = open_channel();
    bool ok = true;
    for (int i = 0; i < count; ++i) {
        struct _pulse pulse = {0};
        long token = i + 1;
        uint64_t start = now_ns();
        check_sys(MsgSendPulse(channel.coid, -1, _PULSE_CODE_MINAVAIL, token) != -1,
                  "MsgSendPulse");
        arm_timeout(_NTO_TIMEOUT_RECEIVE);
        check_sys(MsgReceivePulse(channel.chid, &pulse, sizeof pulse, NULL) == 0,
                  "MsgReceivePulse");
        ns[i] = elapsed(start, now_ns());
        if (pulse.code != _PULSE_CODE_MINAVAIL || pulse.value.sival_long != token) ok = false;
    }
    close_channel(channel);
    return ok;
}
#endif

struct probe {
    const char *id;
    bool (*run)(uint64_t *, int);
};

static const struct probe probes[] = {
    {"clock", probe_clock}, {"mutex", probe_mutex},
    {"pipe", probe_pipe}, {"shm", probe_shm},
#ifdef __QNX__
    {"ipc", probe_ipc}, {"pulse", probe_pulse},
#endif
};
enum { PROBE_COUNT = sizeof probes / sizeof probes[0] };

struct result {
    const struct probe *probe;
    bool passed;
    uint64_t p50, p99, maximum;
};

static int parse_steps(char *csv, struct result *results) {
    bool seen[PROBE_COUNT] = {false};
    int count = 0;
    char *next;
    do {
        next = strchr(csv, ',');
        if (next) *next++ = '\0';
        int index = 0;
        while (index < PROBE_COUNT && strcmp(csv, probes[index].id) != 0) ++index;
        require(index < PROBE_COUNT, "Unknown or unsupported step for this target.");
        require(!seen[index], "Duplicate step.");
        seen[index] = true;
        results[count++].probe = &probes[index];
        csv = next;
    } while (csv);
    return count;
}

static int parse_samples(const char *arg) {
    int n = 0;
    require(*arg != '0', "Leading zero in sample count.");
    for (; *arg; ++arg) {
        require(*arg >= '0' && *arg <= '9', "Expected decimal sample count.");
        n = n * 10 + (*arg - '0');
        require(n <= MAX_SAMPLES, "Too many samples.");
    }
    require(n >= MIN_SAMPLES, "Too few samples.");
    return n;
}

static const char *verify_target(const char *target, const struct utsname *os) {
#ifdef __QNX__
    require(strcmp(os->sysname, "QNX") == 0 && strncmp(os->release, "8.", 2) == 0,
            "Expected QNX OS 8.");
    const char *version = os->release + 2;
    for (;;) {
        size_t digits = strspn(version, "0123456789");
        require(digits > 0, "Invalid QNX release.");
        version += digits;
        if (!*version) break;
        require(*version++ == '.', "Invalid QNX release.");
    }
    /* QNX uname -m can identify the board. Use the ISA reported by uname -p. */
    char cpu[64];
    size_t length = confstr(_CS_ARCHITECTURE, cpu, sizeof cpu);
    require(length > 0 && length <= sizeof cpu, "Cannot determine QNX CPU architecture.");
    if (!strcmp(cpu, "x86_64") || !strcmp(cpu, "amd64"))
        require(!strcmp(target, "x86_64"), "Expected an x86_64 target.");
    else if (!strcmp(cpu, "aarch64le") || !strcmp(cpu, "aarch64") || !strcmp(cpu, "arm64"))
        require(!strcmp(target, "aarch64le"), "Expected an aarch64le target.");
    else
        require(false, "Unsupported QNX CPU architecture.");
    return target;
#else
    require(!strcmp(target, "host"), "Native targets require a QNX 8 executable.");
    require(!strcmp(os->sysname, "Darwin") || !strcmp(os->sysname, "Linux"),
            "Host preview requires Linux or macOS.");
    const char *valid = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-";
    require(*os->machine && !os->machine[strspn(os->machine, valid)], "Invalid host architecture.");
    return os->machine;
#endif
}

static int compare_ns(const void *left, const void *right) {
    uint64_t a = *(const uint64_t *)left, b = *(const uint64_t *)right;
    return (a > b) - (a < b);
}

int main(int argc, char **argv) {
    require(argc == 4, "Usage: probes <target> <step,...> <samples>");
    struct utsname os;
    check_sys(uname(&os) != -1, "uname");
    const char *arch = verify_target(argv[1], &os);
    struct result results[PROBE_COUNT];
    int count = parse_steps(argv[2], results);
    int n = parse_samples(argv[3]);

    static uint64_t ns[MAX_SAMPLES];
    for (int i = 0; i < count; ++i) {
        struct result *r = &results[i];
        r->passed = r->probe->run(ns, n);
        qsort(ns, (size_t)n, sizeof ns[0], compare_ns);
        /* Nearest rank: ceil(p*n / 100) - 1, without floating point. */
        r->p50 = ns[(50 * n - 1) / 100];
        r->p99 = ns[(99 * n - 1) / 100];
        r->maximum = ns[n - 1];
    }

    printf("{\"schema\":1,\"target\":\"%s\",\"system\":\"%s\",\"arch\":\"%s\","
           "\"samples\":%d,\"results\":[", argv[1], os.sysname, arch, n);
    for (int i = 0; i < count; ++i) {
        const struct result *r = &results[i];
        printf("%s{\"id\":\"%s\",\"status\":\"%s\",\"p50_ns\":%" PRIu64
               ",\"p99_ns\":%" PRIu64 ",\"max_ns\":%" PRIu64 "}",
               i ? "," : "", r->probe->id, r->passed ? "pass" : "fail",
               r->p50, r->p99, r->maximum);
    }
    puts("]}");
    check_sys(fflush(stdout) == 0 && !ferror(stdout), "write report");
    return EXIT_SUCCESS;
}
