// This replaces only the stream driver of adapter.c in the exported kit.
// It uses the same sample wrapper and simulated I/O as the recorded run.
struct trial {
    const char *name;
    uint8_t request[INPUT_BYTES], expected[OUTPUT_BYTES];
};
#include "vectors.h"

int main(void) {
    static const char *const fields[] = {
        "exit", "attempts", "reads", "cleanup calls", "published readings",
        "end of sequence", "startup writes", "adapter error"
    };
    const size_t count = sizeof tests / sizeof tests[0];
    size_t failures = 0;
    if (sizeof(float) != 4) return 2;
    for (size_t t = 0; t < count; t++) {
        memcpy(input, tests[t].request, INPUT_BYTES);
        const uint8_t *actual = run();
        for (size_t i = 0; i < OUTPUT_BYTES; i++) {
            if (actual[i] == tests[t].expected[i]) continue;
            fprintf(stderr, "FAIL %s | %s [%zu] expected %u, got %u\n",
                tests[t].name, i < 8 ? fields[i] : "value bits", i,
                (unsigned)tests[t].expected[i], (unsigned)actual[i]);
            failures++;
            break;
        }
    }
    printf("%zu of %zu cases matched the QNX reference\n", count - failures, count);
    return failures ? 1 : 0;
}
