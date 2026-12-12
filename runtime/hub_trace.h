#ifndef QNX_HUB_TRACE_H
#define QNX_HUB_TRACE_H

#include <stdio.h>

/* One writer per capture. The caller owns the stream and checks fclose.
 * Return 0 on success or -1 on error. Discard a failed capture in full. */
struct hub_trace {
    FILE *stream;
    unsigned rows;
};

static inline int hub_trace_begin(struct hub_trace *trace, FILE *stream) {
    if (!trace) return -1;
    trace->stream = NULL;
    trace->rows = 0;
    if (!stream || ferror(stream) ||
        fputs("generation,sequence,value,observed\n", stream) == EOF) return -1;
    trace->stream = stream;
    return 0;
}

/* Record even ignored arrivals, using the output *after* the callback. */
static inline int hub_trace_record(struct hub_trace *trace, unsigned generation,
                                   unsigned sequence, unsigned value, unsigned observed) {
    if (!trace || !trace->stream) return -1;
    if (trace->rows >= 64 || generation < 1 || generation > 999 ||
        sequence < 1 || sequence > 999 || value > 99 || observed > 99 ||
        fprintf(trace->stream, "%u,%u,%u,%u\n", generation, sequence, value, observed) < 0) {
        trace->stream = NULL;  /* A skipped row would shift every later observation. */
        return -1;
    }
    ++trace->rows;
    return 0;
}

static inline int hub_trace_end(struct hub_trace *trace) {
    if (!trace || !trace->stream) return -1;
    FILE *stream = trace->stream;
    trace->stream = NULL;
    return fflush(stream) == 0 && !ferror(stream) && trace->rows > 0 ? 0 : -1;
}

#endif
