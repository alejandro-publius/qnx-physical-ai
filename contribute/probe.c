/* Included only in the candidate translation unit. The QNX bus verifies the
 * count and rolling checksum independently of this first-difference probe. */
#undef main
#undef smbus_write_byte_data
static const uint8_t wanted_bytes[] = {
#include "expected.inc"
};
static unsigned first_change, actual_byte;
static int candidate_send(unsigned bus, uint8_t address, uint8_t reg, uint8_t value) {
    if (!first_change && (calls >= sizeof(wanted_bytes) || wanted_bytes[calls] != value)) {
        first_change = calls + 1;
        actual_byte = value;
    }
    return observe_write(bus, address, reg, value);
}
#define smbus_write_byte_data candidate_send
#define main contributed_main
#include "submitted.c"
#undef main
static int sample_main(void) {
    int status = contributed_main();
    fprintf(stderr, "FIRST %u %u ", first_change, actual_byte);
    return status;
}
