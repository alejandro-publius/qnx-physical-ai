/* Test double for the pinned sample only. No real I/O or wall-clock delays. */
#ifndef HUB_I2C_SHIM_H
#define HUB_I2C_SHIM_H
#include <stdint.h>
#ifndef EOK
#define EOK 0
#endif
#define I2C_SUCCESS 0
int smbus_write_block_data(int bus, int address, int reg, const uint8_t *data, int length);
int smbus_write_byte_data(int bus, int address, int reg, uint8_t value);
int smbus_read_byte_data(int bus, int address, int reg, uint8_t *value);
void smbus_cleanup(int bus);
void hub_wait(unsigned micros);
#define usleep hub_wait
#endif
