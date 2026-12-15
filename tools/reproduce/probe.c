/* QNX Hub's test of Phila's portable alarm state machine.
 * Fixed synthetic samples and timestamps. No clock, hardware or patient data.
 * SPDX-License-Identifier: MIT
 */
#include "phila/beds.h"
#include <stdio.h>
#include <stdlib.h>

#define MS 1000000LL
#define CAP 64
static ward_t ward;
static bed_event_t events[CAP];

static int feed(sensor_t sensor, int a, int b, int ms) {
    const int16_t pair[2] = {a, b};
    const int64_t t = ms * MS;
    return ward_reading(&ward, 0, sensor, pair, t, t, t, events, CAP);
}

static void report(const char *scenario, int ms, int n) {
    const bed_t *bed = &ward.bed[0];
    if (n < 0 || n > CAP) exit(2);
    printf("%s %d %d %d %d %d", scenario, ms,
        bed->have[SENSOR_PULSE_OX] ? bed->val[SENSOR_PULSE_OX][0] : -1,
        bed->alarm_level != NEWS2_RISK_LOW, bed->lost[SENSOR_PULSE_OX], bed->complete);
    for (int i = 0; i < n; ++i) {
        if (events[i].bed == 0) printf(" %s", bed_event_name(events[i].kind));
    }
    putchar('\n');
}

/* Keep the other inputs fresh. A silent probe sends no value whatsoever. */
static void others(int ms) {
    if (feed(SENSOR_RESP, 16, 0, ms) || feed(SENSOR_TEMP, 370, 0, ms) ||
        feed(SENSOR_BP, 120, 0, ms)) exit(3);
}

static void exercise(const char *name, int silence) {
    const scenario_t sc = {SCN_WARD, 1};
    ward_init(&ward, &sc, 0);
    others(0);
    report(name, 0, feed(SENSOR_PULSE_OX, 97, 70, 0));
    report(name, 1000, feed(SENSOR_PULSE_OX, 89, 70, 1000));
    if (silence) {
        others(3999);
        report(name, 3999, ward_check_silence(&ward, 3999 * MS, events, CAP));
        report(name, 4000, ward_check_silence(&ward, 4000 * MS, events, CAP));
    } else {
        report(name, 2000, feed(SENSOR_PULSE_OX, -1, -1, 2000));
        report(name, 3000, feed(SENSOR_PULSE_OX, -1, -1, 3000));
    }
    others(5000);
    report(name, 5000, feed(SENSOR_PULSE_OX, 97, 70, 5000));
}

int main(void) {
    exercise("disconnect", 0);
    exercise("silence", 1);
    return 0;
}
