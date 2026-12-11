#include "stream.h"

#include <inttypes.h>
#include <string.h>

/* Bounded storage; drain oversize/binary lines in full to preserve record boundaries. */
static int read_row(FILE *f, char row[CSV_ROW_BYTES]) {
    size_t used = 0;
    int ch, bad = 0, consumed = 0;
    while ((ch = fgetc(f)) != EOF) {
        consumed = 1;
        if (ch == '\n') break;
        if (ch == 0 || used >= CSV_ROW_BYTES - 1U) bad = 1;
        else row[used++] = (char)ch;
    }
    if (ch == EOF && ferror(f)) return -1;
    if (ch == EOF && !consumed) return 0;
    if (used && row[used - 1] == '\r') --used;
    row[bad ? 0 : used] = '\0';
    return 1;
}

int csv_drive(FILE *src, FILE *out, consume_row sink, void *context) {
    char row[CSV_ROW_BYTES];
    int got, first = 1;
    if (fputs(OUTPUT_HEADER "\n", out) == EOF) return -1;
    while ((got = read_row(src, row)) > 0) {
        if (first) {
            first = 0;
            if (!strcmp(row, INPUT_HEADER)) continue;
        }
        if (sink(context, row) != 0) return -1;
    }
    if (got < 0 || fflush(out) != 0) return -1;
    return 0;
}

void format_receipt(struct observer *s, const char *line, char out[RECEIPT_BYTES]) {
    struct observation v = {0};
    const int valid = observation_parse(line, &v);
    enum decision d = observer_step(s, valid ? &v : NULL);
    (void)snprintf(out, RECEIPT_BYTES, "%" PRIu32 ",%" PRIu32 ",%" PRIu32 ",%s,%s",
        v.tick, v.epoch, v.seq, decision_label(d), decision_reason(d));
}
