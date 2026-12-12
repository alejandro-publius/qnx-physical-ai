/* Host test double for the BH1750 example's direct I²C calls. */
#ifndef HUB_LIGHT_I2C_H
#define HUB_LIGHT_I2C_H
#include <stdint.h>

#define I2C_SUCCESS 0
#define I2C_ERROR_NOT_CONNECTED (-1)
#define I2C_ERROR_ALLOC_FAILED (-2)
#define I2C_ERROR_OPERATION_FAILED (-3)
int smbus_write_byte(unsigned bus, uint8_t address, uint8_t value);
int smbus_read_block(unsigned bus, uint8_t address, uint8_t *bytes, uint8_t size);
int smbus_cleanup(unsigned bus);
#endif
