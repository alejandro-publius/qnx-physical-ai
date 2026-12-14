/* Reference adapter plus six deliberate faults. See README.md for the ABI. */
#include <stdint.h>
#ifndef FAULT
#define FAULT 0
#endif

static unsigned epoch, serial, shown;

void hub_reset(void) {
    epoch = serial = shown = 0;
}

unsigned hub_receive(unsigned generation, unsigned sequence, unsigned value) {
#if FAULT == 1
    /* A device can renumber a valid platform downward. */
    if (value < shown) return shown;
#elif FAULT == 2
    /* Accepting any different sequence lets old updates roll back the display. */
    if (epoch == generation && sequence != serial) serial = 0;
#elif FAULT == 3
    /* A legitimate zero is mistaken for missing data. */
    if (!value) return shown;
#elif FAULT == 4
    /* Storing only one byte aliases different generations. */
    generation = (uint8_t)generation;
#elif FAULT == 5
    /* The sequence itself can also exceed 255. */
    sequence = (uint8_t)sequence;
#endif
#if FAULT == 6
    const unsigned stride = 10;
#else
    const unsigned stride = 1000;
#endif
    if (stride * generation + sequence > stride * epoch + serial) {
        epoch = generation;
        serial = sequence;
        shown = value;
    }
    return shown;
}
