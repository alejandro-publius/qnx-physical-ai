#include "stream.h"

#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static unsigned cases;
#define CHECK(expr) do { if (!(expr)) { \
    fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #expr); exit(EXIT_FAILURE); \
} } while (0)

static void expect(struct observer *s, const char *row, const char *output) {
    char found[RECEIPT_BYTES];
    format_receipt(s, row, found);
    if (strcmp(found, output)) {
        fprintf(stderr, "row: %s\nobserved: %s\nexpected: %s\n", row, found, output);
        exit(EXIT_FAILURE);
    }
}

static void grammar(void) {
    struct observation x;
    const char *bad[] = {
        "", ",", "1,1,1,sample,", "1,1,1,sample,3.2", "1,1,1,sample,-1",
        "1,1,1,sample,NaN", "1,1,1,sample,+301", "1,1,1,sample,0x12C",
        "1,1,1,sample,300,", "1,1,1,sample,2147483648", "1,1,1,sample,00000000300",
        "1,1,1,restart,1", "1,1,1,gap,1", "0,1,1,sample,300", "1,1,0,sample,300",
        "1,1,1,unknown,300", "1,1,1,Sample,300", " 1,1,1,sample,300",
        "1,1,1,sample,300 ", "2147483648,1,1,gap,0", "1,0,1,gap,0", "1,1,1,gap,"
    };
    CHECK(!observation_parse(NULL, &x));
    CHECK(!observation_parse("1,1,1,sample,300", NULL));
    for (size_t i=0; i<sizeof(bad)/sizeof(bad[0]); ++i) CHECK(!observation_parse(bad[i], &x));
    CHECK(observation_parse("2147483647,2147483647,2147483647,sample,2147483647", &x));
    CHECK(x.tick == INT32_MAX && x.epoch == INT32_MAX && x.seq == INT32_MAX && x.mm == INT32_MAX);
    CHECK(observation_parse("0000000001,01,1,sample,0000000300", &x));
    CHECK(x.tick == 1U && x.epoch == 1U && x.seq == 1U && x.mm == 300U);
}

static void startup_and_distance(void) {
    struct observer s; observer_init(&s);
    expect(&s, "1,1,1,sample,300", "1,1,1,HOLD,recovering");
    expect(&s, "2,1,2,sample,300", "2,1,2,CONTINUE,clear");
    expect(&s, "3,1,3,sample,2147483647", "3,1,3,CONTINUE,clear");
    expect(&s, "4,1,4,sample,299", "4,1,4,HOLD,near");
    expect(&s, "5,1,5,sample,300", "5,1,5,HOLD,recovering");
    expect(&s, "6,1,6,sample,0", "6,1,6,HOLD,near");
    expect(&s, "7,1,7,sample,300", "7,1,7,HOLD,recovering");
    expect(&s, "8,1,8,sample,301", "8,1,8,CONTINUE,clear");
}

static void dropout_and_duplicate(void) {
    struct observer s; observer_init(&s);
    expect(&s, "1,1,3,sample,500", "1,1,3,HOLD,seq_gap");
    expect(&s, "2,1,4,sample,500", "2,1,4,HOLD,recovering");
    expect(&s, "3,1,5,sample,500", "3,1,5,CONTINUE,clear");
    expect(&s, "4,1,6,gap,0", "4,1,6,HOLD,gap");
    expect(&s, "5,1,7,sample,500", "5,1,7,HOLD,recovering");
    expect(&s, "6,1,7,sample,500", "6,1,7,HOLD,stale_seq");
    CHECK(s.tick == 5 && s.seq == 7 && s.clear_streak == 0);
    expect(&s, "6,1,8,sample,500", "6,1,8,HOLD,recovering");
    expect(&s, "8,1,9,sample,500", "8,1,9,CONTINUE,clear");
}

static void restart_and_old_identities(void) {
    struct observer s; observer_init(&s);
    expect(&s, "1,1,1,sample,500", "1,1,1,HOLD,recovering");
    expect(&s, "3,3,1,restart,0", "3,3,1,HOLD,wrong_epoch");
    CHECK(s.epoch == 1 && s.tick == 1 && s.seq == 1);
    expect(&s, "2,2,8,restart,0", "2,2,8,HOLD,restart");
    CHECK(s.epoch == 2 && s.tick == 2 && s.seq == 8);
    expect(&s, "3,1,2,sample,500", "3,1,2,HOLD,wrong_epoch");
    expect(&s, "3,2,9,sample,500", "3,2,9,HOLD,recovering");
    expect(&s, "3,2,10,sample,500", "3,2,10,HOLD,stale_tick");
    expect(&s, "4,2,10,sample,500", "4,2,10,HOLD,recovering");
    expect(&s, "5,2,11,sample,500", "5,2,11,CONTINUE,clear");
    expect(&s, "6,2,12,restart,0", "6,2,12,HOLD,wrong_epoch");
    expect(&s, "7,3,15,sample,500", "7,3,15,HOLD,wrong_epoch");
    CHECK(s.epoch == 2 && s.tick == 5 && s.seq == 11);
}

static void malformed_clears_streak(void) {
    struct observer s; observer_init(&s);
    expect(&s, "1,1,1,sample,301", "1,1,1,HOLD,recovering");
    expect(&s, "2,1,2,restart,7", "0,0,0,HOLD,malformed");
    CHECK(s.tick == 1 && s.seq == 1 && s.clear_streak == 0);
    expect(&s, "2,1,2,sample,301", "2,1,2,HOLD,recovering");
    expect(&s, "3,1,3,sample,301", "3,1,3,CONTINUE,clear");
    struct observation invalid = {1, 3, 1, (enum event_kind)90, 2};
    CHECK(observer_step(&s, &invalid) == HOLD_MALFORMED);
    CHECK(s.clear_streak == 0 && s.tick == 3);
    CHECK(!strcmp(decision_label((enum decision)90), "HOLD"));
}

struct recorder { struct observer s; FILE *out; unsigned seen; };
static int log_row(void *r, const char *text) {
    struct recorder *log = r; char output[RECEIPT_BYTES];
    format_receipt(&log->s, text, output);
    ++log->seen;
    return fprintf(log->out, "%s\n", output) < 0 ? -1 : 0;
}

static void bounded_stream(void) {
    FILE *src = tmpfile(), *out = tmpfile();
    CHECK(src && out);
    fputs(INPUT_HEADER "\r\n1,1,1,sample,321\r\n", src);
    for (unsigned i=0; i<CSV_ROW_BYTES + 10; i++) fputc('x', src);
    fputs("\n2,1,2,sample,321\n3,1,3,sample,", src);
    fputc('\0', src); fputs("500\n\n3,1,3,sample,321", src); /* final row has no LF */
    rewind(src);
    struct recorder r = { .out = out }; observer_init(&r.s);
    CHECK(csv_drive(src, out, log_row, &r) == 0 && r.seen == 6);
    rewind(out);
    const char *exp[] = { OUTPUT_HEADER "\n", "1,1,1,HOLD,recovering\n", "0,0,0,HOLD,malformed\n",
        "2,1,2,HOLD,recovering\n", "0,0,0,HOLD,malformed\n", "0,0,0,HOLD,malformed\n",
        "3,1,3,HOLD,recovering\n" };
    char row[RECEIPT_BYTES];
    for (size_t i=0; i<sizeof(exp)/sizeof(exp[0]); i++) {
        CHECK(fgets(row, (int)sizeof(row), out) != NULL); CHECK(!strcmp(row, exp[i]));
    }
    CHECK(fgetc(out) == EOF);
    fclose(out); fclose(src);
}

static void data_not_header(void) {
    FILE *src = tmpfile(), *out = tmpfile(); CHECK(src && out);
    fputs("1,1,1,sample,500\n" INPUT_HEADER "\n2,1,2,sample,500", src); rewind(src);
    struct recorder r = { .out = out }; observer_init(&r.s);
    CHECK(csv_drive(src, out, log_row, &r) == 0 && r.seen == 3 && r.s.clear_streak == 1);
    fclose(out); fclose(src);
}

static void no_wrap(void) {
    struct observer s = { INT32_MAX-2U, INT32_MAX-1U, INT32_MAX-1U, 1 };
    expect(&s, "2147483646,2147483646,2147483647,sample,300", "2147483646,2147483646,2147483647,CONTINUE,clear");
    expect(&s, "2147483647,2147483647,1,restart,0", "2147483647,2147483647,1,HOLD,restart");
    expect(&s, "1,1,1,sample,800", "1,1,1,HOLD,stale_tick");
    CHECK(s.tick == INT32_MAX && s.epoch == INT32_MAX);
}

static void run(const char *name, void (*test)(void)) { test(); ++cases; printf("ok %u - %s\n", cases, name); }
int main(void) {
    run("canonical integer grammar and bounds", grammar);
    run("inclusive 300 mm threshold and recovery", startup_and_distance);
    run("gap, skip and duplicate sequence recovery", dropout_and_duplicate);
    run("restart generation and rejected watermarks", restart_and_old_identities);
    run("malformed rows are fail-closed", malformed_clears_streak);
    run("bounded reader: CRLF, oversize, NUL, blank and final unterminated row", bounded_stream);
    run("header is optional only at the beginning", data_not_header);
    run("no integer wraparound", no_wrap);
    printf("passed %u native host scenarios\n", cases);
    return EXIT_SUCCESS;
}
