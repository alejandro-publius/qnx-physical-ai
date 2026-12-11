#ifndef PL_STREAM_H
#define PL_STREAM_H

#include "observation.h"
#include <stdio.h>

enum { CSV_ROW_BYTES = 192, RECEIPT_BYTES = 112 };
#define INPUT_HEADER "tick,epoch,seq,kind,value"
#define OUTPUT_HEADER "tick,epoch,seq,verdict,reason"

/* Accept a line's bytes as a complete logical record (exclusive of trailing newline). */
typedef int (*consume_row)(void *context, const char *text);
int csv_drive(FILE *src, FILE *out, consume_row sink, void *context);
void format_receipt(struct observer *state, const char *line, char out[RECEIPT_BYTES]);

#endif
