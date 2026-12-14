/* Offline harness. Each case starts from an empty receiver. */
#include <stdio.h>
#include <stdlib.h>
#include "cases.h"

extern void hub_reset(void);
extern unsigned hub_receive(unsigned generation, unsigned sequence, unsigned value);

#if defined(__QNX__)
#if __QNX__ < 800 || __QNX__ >= 900
#error Use QNX SDP 8
#endif
#if defined(__aarch64__)
#define TARGET "qnx8-aarch64le"
#elif defined(__x86_64__)
#define TARGET "qnx8-x86_64"
#else
#error Unsupported target architecture
#endif
#else
#define TARGET "host"
#endif

int main(void) {
    unsigned errors = 0;
    unsigned at = 0;
    const unsigned count = sizeof(lengths)/sizeof(lengths[0]);
    printf("{\"suite\":\"%s\",\"target\":\"%s\",\"answers\":\"",SUITE,TARGET);
    for (unsigned i = 0; i < count; i++) {
        hub_reset();
        unsigned mismatches = 0;
        for (unsigned j = 0; j < lengths[i]; j++) {
            const struct event *e = &events[at++];
            unsigned reply = hub_receive(e->generation,e->sequence,e->value);
            if (reply > 99) {
                fprintf(stderr, "Invalid reply in case %u, message %u\n", i + 1, j + 1);
                return 2;
            }
            if (reply != e->expected) mismatches++;
            printf("%02u",reply);
        }
        if (mismatches) errors++;
    }
    puts("\"}");
    if (at != sizeof(events)/sizeof(events[0]) || fflush(stdout) || ferror(stdout)) return 2;
    fprintf(stderr, "%u / %u cases passed on %s\n", count - errors, count, TARGET);
    return errors ? 1 : 0;
}
