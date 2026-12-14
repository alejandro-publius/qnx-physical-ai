/* Offline, synthetic CSV verifier. Only stdin and stdout are used.
 * Rebuild each canonical row from the first row's device, scenario and seed.
 * The packet receiver below sees metadata, never the reference numeric value. */
#include <stdint.h>
#include <stdio.h>
#include <string.h>

enum { FRAMES = 120, LINE = 512, ROBOT = 0, SEQUENCER, MONITOR, SCANNER };
enum { CLEAN = 0, INCIDENT, BURST };
static const char *const devices[] = {"robot", "sequencer", "monitor", "scanner"};
static const char *const scenarios[] = {"clean", "incident", "burst"};
static const char header[] =
    "origin,device,scenario,seed,index,t,expectedSource,observedSource,expectedSeq,"
    "observedSeq,expected,observed,guarded,fault,held,reason,detail";

struct packet { char source; int seq, value; };
struct totals { int held, missing, equal, first; };

/* 1 = row, 0 = end, -1 = malformed or oversized. No embedded NULs. */
static int read_line(char *out) {
    size_t n = 0;
    for (;;) {
        int c = getchar();
        if (c == EOF) {
            if (ferror(stdin)) return -1;
            if (!n) return 0;
            break;
        }
        if (c == '\n') break;
        if (c == '\r') {
            if (getchar() != '\n') return -1;
            break;
        }
        if (c < 32 || c > 126 || n >= LINE - 1) return -1;
        out[n++] = (char)c;
    }
    out[n] = '\0';
    return 1;
}

static int identity(const char *row, int *dev, int *scenario, int *seed) {
    char d[16], s[16], n[5];
    if (sscanf(row, "synthetic,%15[a-z],%15[a-z],%4[0-9]", d, s, n) != 3) return 0;
    *seed = 0;
    for (int i = 0; n[i]; ++i) *seed = 10 * *seed + n[i] - '0';
    for (*dev = ROBOT; *dev <= SCANNER && strcmp(devices[*dev], d); ++*dev) {}
    for (*scenario = CLEAN; *scenario <= BURST && strcmp(scenarios[*scenario], s); ++*scenario) {}
    return *dev <= SCANNER && *scenario <= BURST && *seed > 0;
}

static void generate(struct packet *stream, int dev, int seed) {
    uint32_t state = (uint32_t)(seed + 17 * dev);
    for (int i = 0; i < FRAMES; ++i) {
        state = state * UINT32_C(1664525) + UINT32_C(1013904223);
        int phase = (i + 17 * dev + seed) % 56;
        stream[i].source = dev == MONITOR && i >= 45 ? 'B' : 'A';
        stream[i].seq = i + 1;
        stream[i].value = 17 + 2 * (phase <= 28 ? phase : 56 - phase) + (int)(state >> 29);
    }
}

static struct packet deliver(const struct packet *stream, int i, int dev, int scenario) {
    int start = -1;
    if (scenario != CLEAN && i >= 45 && i < 57) start = 45;
    if (scenario == BURST && i >= 74 && i < 82) start = 74;
    if (scenario == BURST && i >= 96 && i < 102) start = 96;
    if (start < 0) return stream[i];
    if (dev == ROBOT) return stream[start - 1];
    if (dev == SEQUENCER) return (struct packet){0, 0, 0};
    if (dev == SCANNER) return stream[i + ((i - start) % 2 ? -1 : 1)];
    struct packet old = stream[i];
    old.source = 'A';
    return old;
}

static const char *check(struct packet p, char active, int slot, int previous, char *detail) {
    if (!p.source) {
        snprintf(detail, LINE, "Packet %d did not arrive. The value is unknown.", slot);
        return "missing";
    }
    if (p.source != active) {
        snprintf(detail, LINE, "\"The reading matches, but it came from A after the switch to B.\"");
        return "source";
    }
    if (p.seq <= previous) {
        snprintf(detail, LINE, "Position update %d repeated. Expected %d.", p.seq, slot);
        return "stale";
    }
    if (p.seq != slot) {
        snprintf(detail, LINE, "Frame %d arrived in slot %d. The display skipped it.", p.seq, slot);
        return "order";
    }
    snprintf(detail, LINE, "Update %d arrived in order from source %c.", p.seq, p.source);
    return "ok";
}

static int fail(const char *error, int line) {
    printf("{\"verdict\":\"reject\",\"error\":\"%s\",\"line\":%d}\n", error, line);
    return 1;
}

int main(void) {
    char row[LINE], canonical[LINE], detail[LINE];
    int dev, scenario, seed, previous = 0;
    struct packet stream[FRAMES];
    struct totals sum = {0, 0, 0, -1};
    if (read_line(row) != 1 || strcmp(row, header)) return fail("header", 1);
    if (read_line(row) != 1 || !identity(row, &dev, &scenario, &seed)) return fail("identity", 2);
    generate(stream, dev, seed);
    for (int i = 0; i < FRAMES; ++i) {
        if (i && read_line(row) != 1) return fail("row", i + 2);
        struct packet p = deliver(stream, i, dev, scenario);
        struct packet ref = stream[i];
        const char *reason = check(p, ref.source, i + 1, previous, detail);
        const char *held = "false";
        char stamp[16], source[2] = {p.source, 0}, seq[16] = "", value[16] = "", guarded[16] = "";
        if (i % 5) snprintf(stamp, sizeof stamp, "%d.%d", i / 5, (i % 5) * 2);
        else snprintf(stamp, sizeof stamp, "%d", i / 5);
        if (p.source) {
            snprintf(seq, sizeof seq, "%d", p.seq);
            snprintf(value, sizeof value, "%d", p.value);
        }
        if (strcmp(reason, "ok")) {
            held = "true";
            ++sum.held;
            if (sum.first < 0) sum.first = i;
            if (!p.source) ++sum.missing;
            else if (p.value == ref.value) ++sum.equal;
        } else {
            previous = p.seq;
            snprintf(guarded, sizeof guarded, "%d", p.value);
        }
        /* Compare exact CSV cells, including blank holds, quoted details and
         * run identity on every row. No permissive CSV or float conversion. */
        int size = snprintf(canonical, sizeof canonical,
            "synthetic,%s,%s,%d,%d,%s,%c,%s,%d,%s,%d,%s,%s,%s,%s,%s,%s",
            devices[dev], scenarios[scenario], seed, i, stamp, ref.source, source,
            ref.seq, seq, ref.value, value, guarded, held, held, reason, detail);
        if (size < 0 || size >= LINE || strcmp(canonical, row)) return fail("mismatch", i + 2);
    }
    if (read_line(row) != 0) return fail("trailing data", FRAMES + 2);
    printf("{\"verdict\":\"match\",\"origin\":\"synthetic\",\"device\":\"%s\","
           "\"scenario\":\"%s\",\"seed\":%d,\"frames\":%d,\"accepted\":%d,"
           "\"held\":%d,\"faults\":%d,\"missing\":%d,\"equalValueFaults\":%d,\"firstFaultIndex\":",
           devices[dev], scenarios[scenario], seed, FRAMES, FRAMES - sum.held,
           sum.held, sum.held, sum.missing, sum.equal);
    if (sum.first < 0) puts("null}");
    else printf("%d}\n", sum.first);
    return 0;
}
