/* Test double for the SHT3x sample. No hardware access or real sleeps. */
#ifndef HUB_CLIMATE_I2C_H
#define HUB_CLIMATE_I2C_H
#include <stdint.h>

#define I2C_SUCCESS 0
int smbus_write_block(unsigned bus, uint8_t address, const uint8_t *bytes, uint8_t size);
int smbus_read_block(unsigned bus, uint8_t address, uint8_t *bytes, uint8_t size);
int smbus_cleanup(unsigned bus);
void climate_wait(unsigned microseconds);
#define usleep climate_wait
#endif
