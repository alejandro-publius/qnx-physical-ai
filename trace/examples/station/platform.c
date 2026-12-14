#include "transport.h"

/* The station sign stores a revision and a platform number separately.
 * Each generation reserves 1,000 sequence slots in the revision space. */
static unsigned display(struct update incoming, bool legacy) {
    static unsigned revision, platform;
    unsigned next = 1000 * incoming.generation + incoming.sequence;
    if (legacy && revision / 1000 != incoming.generation) revision = 0;
    if (next > revision) {
        revision = next;
        platform = incoming.value;
    }
    return platform;
}
