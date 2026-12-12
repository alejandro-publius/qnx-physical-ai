/* Independent gate-by-gate reference for the eight-parcel conveyor.
 * One line per scenario: mode, parcel, extra delay (ms), spacing (ms).
 * Echo the vector and the source + route for each gate, FIFO then ID.
 * Only standard C11 input/output is needed on the target. */
#include <stdbool.h>
#include <stdio.h>

enum { COUNT = 8, TRANSIT = 120, DEADLINE = 2000, MISSING = 30000 };

static int number(int separator, int minimum, int maximum) {
    int c = getchar();
    if (c < '0' || c > '9') return -1;
    int value = c - '0';
    while ((c = getchar()) != separator) {
        if (c < '0' || c > '9' || value == 0) return -1;
        value = value * 10 + (c - '0');
        if (value > maximum) return -1;
    }
    return value >= minimum && value <= maximum ? value : -1;
}

/* No event list or arrival queue. At each deadline, choose the earliest
 * unused eligible scan, breaking delivery ties by the physical scan order. */
static void route(const int arrival[COUNT], int spacing, bool tracked) {
    bool used[COUNT] = {false};
    putchar(' ');
    for (int gate = 0; gate < COUNT; ++gate) {
        int deadline = gate * spacing + DEADLINE;
        int pick = -1;
        for (int scan = 0; scan < COUNT; ++scan) {
            if (used[scan] || arrival[scan] > deadline) continue;
            if (tracked && scan != gate) continue;
            if (pick < 0 || arrival[scan] < arrival[pick]) pick = scan;
        }
        if (pick < 0) {
            fputs("0H", stdout);
        } else {
            used[pick] = true;
            putchar('1' + pick);
            putchar(pick % 2 == 0 ? 'A' : 'B');
        }
    }
}

int main(void) {
    int mode;
    unsigned line = 0;
    while ((mode = getchar()) != EOF) {
        ++line;
        if ((mode != 'N' && mode != 'D' && mode != 'O') || getchar() != ' ') goto invalid;
        int parcel = number(' ', 1, COUNT);
        int delay = number(' ', 0, 4000);
        int spacing = number('\n', 800, 1600);
        if (parcel < 0 || delay < 0 || spacing < 0) goto invalid;

        int arrival[COUNT];
        for (int i = 0; i < COUNT; ++i) arrival[i] = i * spacing + TRANSIT;
        if (mode == 'D') arrival[parcel - 1] += delay;
        if (mode == 'O') arrival[parcel - 1] = MISSING;

        printf("%c %d %d %d", mode, parcel, delay, spacing);
        route(arrival, spacing, false);
        route(arrival, spacing, true);
        putchar('\n');
    }
    if (line == 0 || ferror(stdin) || fflush(stdout) != 0 || ferror(stdout)) return 1;
    return 0;

invalid:
    fprintf(stderr, "Invalid conveyor vector at line %u.\n", line);
    return 2;
}
