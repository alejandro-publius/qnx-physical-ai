/* Small timeline driver. "advance" rows stand for the independent scheduler, not a feed event. */
#include "watchdog.h"

#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define TIMELINE_HEADER "at_ns,action,observation"
#define RECEIPT_HEADER "at_ns,due_ns,last_tick,epoch,last_seq,verdict,reason"
enum { TIMELINE_BUFFER = 240 };

static bool to_nanos(const char *text, uint64_t *out) {
    uint64_t value = 0;
    size_t digits = 0;
    while (*text >= '0' && *text <= '9') {
        const uint64_t d = (uint64_t)(*text++ - '0');
        if (++digits > 20 || value > (UINT64_MAX - d) / 10U) return false;
        value = 10U * value + d;
    }
    if (!digits || *text) return false;
    *out = value;
    return true;
}

static int read_timeline_row(char line[TIMELINE_BUFFER]) {
    int c;
    size_t used = 0;
    while ((c = fgetc(stdin)) != EOF && c != '\n') {
        if (!c || used >= TIMELINE_BUFFER - 1U) return -1;
        line[used++] = (char)c;
    }
    if (c == EOF && ferror(stdin)) return -1;
    if (c == EOF && !used) return 0;
    if (used && line[used - 1U] == '\r') --used;
    line[used] = '\0';
    return 1;
}

static bool run_row(char *line, struct watchdog *w, struct wd_result *out) {
    char *rest = strchr(line, ',');
    if (!rest) return false;
    *rest++ = '\0';
    uint64_t ns;
    if (!to_nanos(line, &ns)) return false;
    if (!strcmp(rest, "advance")) {
        *out = wd_advance(w, ns);
        return true;
    }
    const char prefix[] = "observe,";
    if (strncmp(rest, prefix, sizeof(prefix) - 1U)) return false;
    struct observation event;
    const bool valid = observation_parse(rest + sizeof(prefix) - 1U, &event);
    *out = wd_observe(w, ns, valid ? &event : NULL);
    return true;
}

static bool show(const struct wd_receipt *receipt) {
    if (printf("%" PRIu64 ",", receipt->at_ns) < 0) return false;
    if (receipt->signal == WD_SILENCE && printf("%" PRIu64, receipt->due_ns) < 0) return false;
    return printf(",%" PRIu32 ",%" PRIu32 ",%" PRIu32 ",%s,%s\n",
        receipt->tick, receipt->epoch, receipt->seq, wd_verdict(receipt), wd_reason(receipt)) >= 0;
}

int main(int argc, char **argv) {
    uint64_t cadence, start = 0;
    struct watchdog w;
    if ((argc != 2 && argc != 3) || !to_nanos(argv[1], &cadence) ||
        (argc == 3 && !to_nanos(argv[2], &start)) || !wd_init(&w, start, cadence)) {
        fputs("usage: deadline-replay positive_cadence_ns [start_ns] < timeline.csv\n", stderr);
        return EXIT_FAILURE;
    }
    if (puts(RECEIPT_HEADER) == EOF) return EXIT_FAILURE;
    int got;
    size_t n = 0;
    char line[TIMELINE_BUFFER];
    while ((got = read_timeline_row(line)) > 0) {
        ++n;
        if (n == 1 && !strcmp(line, TIMELINE_HEADER)) continue;
        struct wd_result result;
        if (!run_row(line, &w, &result)) {
            fprintf(stderr, "deadline-replay: invalid scheduler row %zu\n", n);
            return EXIT_FAILURE;
        }
        for (size_t i = 0; i < result.count; ++i)
            if (!show(&result.row[i])) return EXIT_FAILURE;
    }
    if (got < 0) {
        fprintf(stderr, "deadline-replay: oversized, binary or unreadable timeline row %zu\n", n + 1);
        return EXIT_FAILURE;
    }
    return fflush(stdout) == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
