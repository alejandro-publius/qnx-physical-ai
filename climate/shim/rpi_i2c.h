#pragma once
#include <stdint.h>
#define I2C_SUCCESS 0
#define I2C_ERROR_OPERATION_FAILED -3
#define I2C_ERROR_CLEANING_UP -4
int smbus_read_block(unsigned bus, uint8_t addr, uint8_t *data, uint8_t size);
int smbus_write_block(unsigned bus, uint8_t addr, const uint8_t *data, uint8_t size);
int smbus_cleanup(unsigned bus);
