#include "transport.h"

/* A score feed can reconnect with its sequence number reset to one. */
static unsigned display(struct update incoming, bool legacy) {
    static struct update score;
    bool changed_feed = incoming.generation != score.generation;
    bool accept = changed_feed ? (legacy || incoming.generation > score.generation)
                               : incoming.sequence > score.sequence;
    if (accept) score = incoming;
    return score.value;
}
