/* Warehouse jobs waiting at a loading dock. Each connection filters its own
 * duplicates. A queued callback can still arrive after its feed is retired. */
#include "hub_trace.h"
#include <stdbool.h>
#include <string.h>

struct feed {
    unsigned generation, last_sequence;
};

struct panel {
    const struct feed *active;
    char digits[2];
};

static void receive(struct panel *panel, struct feed *source, unsigned sequence,
                    unsigned waiting, bool fixed) {
    if (sequence <= source->last_sequence) return;
    source->last_sequence = sequence;
    if (fixed && source != panel->active) return;
    panel->digits[0] = (char)('0' + waiting / 10);
    panel->digits[1] = (char)('0' + waiting % 10);
}

static unsigned read_panel(const struct panel *panel) {
    return 10u * (panel->digits[0] - '0') + (panel->digits[1] - '0');
}

int main(int argc, char **argv) {
    if (argc != 2 || (strcmp(argv[1], "legacy") && strcmp(argv[1], "fixed") &&
                      strcmp(argv[1], "control"))) {
        fputs("Usage: trace-client legacy|fixed|control\n", stderr);
        return 2;
    }
    const bool fixed = strcmp(argv[1], "fixed") == 0;
    const bool control = strcmp(argv[1], "control") == 0;
    struct feed old = {7, 0}, current = {8, 0};
    struct panel panel = {&old, {'0', '0'}};
    const struct {
        struct feed *source;
        unsigned sequence, waiting;
        bool extra;
    } arrivals[] = {
        {&old,     11, 21, false},
        {&old,     12, 20, false},
        {&current,  1, 25, false},
        {&current,  2, 26, false},
        {&old,     13, 19, true},   /* Delayed callback from the retired feed. */
        {&current,  3, 23, false},
        {&current,  3, 18, true},   /* Duplicate sequence with conflicting count. */
        {&current,  4, 22, false},
    };

    struct hub_trace trace;
    if (hub_trace_begin(&trace, stdout)) goto failed;
    for (size_t i = 0; i < sizeof arrivals / sizeof arrivals[0]; ++i) {
        if (control && arrivals[i].extra) continue;
        struct feed *source = arrivals[i].source;
        if (source == &current) panel.active = &current;
        receive(&panel, source, arrivals[i].sequence, arrivals[i].waiting, fixed);
        if (hub_trace_record(&trace, source->generation, arrivals[i].sequence,
                             arrivals[i].waiting, read_panel(&panel))) goto failed;
    }
    if (hub_trace_end(&trace) || fclose(stdout)) goto failed;
    return 0;

failed:
    fputs("Capture failed. Discard the output.\n", stderr);
    return 1;
}
