/* Repeat delivery without any external port. One in-memory event, one consumer.
 * Failure before commit must allow a retry. Later repeats must be idempotent. */
#include <stdio.h>
#include <stdint.h>
struct slot { uint32_t id, payload; unsigned delivered; };
enum outcome { INCOMPLETE, COMMITTED, REPEAT, CONFLICT };

static enum outcome publish_event(volatile struct slot *s, uint32_t id, uint32_t payload, int ready)
{
    if (!ready) return INCOMPLETE;
    if (s->delivered && s->id == id)
        return s->payload == payload ? REPEAT : CONFLICT;
    s->id = id;
    s->payload = payload;
    s->delivered++;
    return COMMITTED;
}

int main(void)
{
    /* Keep the state transitions observable in optimized smoke-test builds. */
    volatile struct slot s = {0, 0, 0};
    if (publish_event(&s, 42, 18, 0) != INCOMPLETE || s.delivered ||
        publish_event(&s, 42, 18, 1) != COMMITTED ||
        publish_event(&s, 42, 18, 1) != REPEAT ||
        publish_event(&s, 42, 19, 1) != CONFLICT ||
        s.delivered != 1 || s.id != 42 || s.payload != 18) return 1;
    puts("library=control version=1.0");
    printf("case=publish status=ok delivered=%u duplicate=%u\n", s.delivered, s.delivered - 1u);
    return 0;
}
