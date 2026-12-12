/* Minimum interface for the matrix sample. Mode bits are host-only tokens. */
#ifndef HUB_MATRIX_SPI_H
#define HUB_MATRIX_SPI_H
#include <stdint.h>

#define SPI_MODE_BODER_MSB 1u
#define SPI_MODE_WORD_WIDTH_8 2u
#define SPI_MODE_CPHA_0 4u
#define SPI_SUCCESS 0
#define SPI_ERROR_OPERATION_FAILED (-3)

int rpi_spi_configure_device(unsigned bus, unsigned device, unsigned mode, uint32_t speed);
int rpi_spi_write_read_data(unsigned bus, unsigned device, uint8_t *out, uint8_t *in, uint32_t size);
int rpi_spi_cleanup_device(unsigned bus, unsigned device);
#endif
