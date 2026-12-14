/* QNX Hub • job queue 1.0.0. This portable code runs in both fixtures.
 * A key represents one logical job. This toy space is scoped to a single test.
 * The owner serializes the check and insertion. A new owner has no memory. */
#ifndef HUB_QUEUE_POLICY
#define HUB_QUEUE_POLICY
#include <stdint.h>
#include <string.h>
enum { STOP, RETRY, REKEY, KEEP, FORGET, POLICY_COUNT };
enum { JOB = 1, STATS, RESET, QUIT };
struct request { int op, key; };
struct counts { int arrivals, queued, ignored, resets; };
struct owner { uint8_t seen[256]; struct counts totals; };
static inline int limit(int policy) { return policy == STOP ? 1 : 3; }
static inline int job_key(int policy, int original, int try_index) {
    return original + (policy == REKEY ? try_index : 0);
}
static inline void accept_job(struct owner *q, int policy, uint8_t key) {
    q->totals.arrivals++;
    if (policy >= REKEY && q->seen[key]) {
        q->totals.ignored++;
        return;
    }
    q->seen[key] = 1;
    q->totals.queued++;
}
static inline void forget_keys(struct owner *q) {
    memset(q->seen,0,sizeof(q->seen));
    q->totals.resets++;
}
#endif
