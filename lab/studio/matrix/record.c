/* Run the pinned, unchanged client against a fresh virtual device for each fault. */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <unistd.h>
#include "rpi_spi.h"

static struct {
    int fault, configured, cleaned, messages;
    unsigned writes, ms;
    uint8_t registers[16];
} spi;

static void require(int valid) {
    if (!valid) {
        fputs("Unexpected MAX7219 bus request or sample output\n", stderr);
        exit(2);
    }
}

int rpi_spi_configure_device(unsigned bus, unsigned device, unsigned mode, uint32_t speed) {
    require(!spi.configured && bus == 0 && device == 0 && speed == 10000000);
    require(mode == (SPI_MODE_BODER_MSB | SPI_MODE_WORD_WIDTH_8 | SPI_MODE_CPHA_0));
    if (spi.fault == -1) return SPI_ERROR_OPERATION_FAILED;
    spi.configured = 1;
    return SPI_SUCCESS;
}

int rpi_spi_write_read_data(unsigned bus, unsigned device, uint8_t *out, uint8_t *in, uint32_t size) {
    require(spi.configured && !spi.cleaned && bus == 0 && device == 0);
    require(out && !in && size == 2 && out[0] < sizeof spi.registers && spi.writes < 30);
    int ok = (int)++spi.writes != spi.fault;
    if (ok) spi.registers[out[0]] = out[1];

    /* This client writes only full rows. Bit 0 represents the first row. */
    unsigned lit = 0;
    for (unsigned i = 0; i < 8; ++i) {
        uint8_t row = spi.registers[1 + i];
        require(row == 0 || row == 255);
        if (spi.registers[12] && row) lit |= 1u << i;
    }
    printf("%s{\"ms\":%u,\"reg\":%u,\"byte\":%u,\"ok\":%s,\"rows\":%u}",
           spi.writes == 1 ? "" : ",", spi.ms, (unsigned)out[0], (unsigned)out[1],
           ok ? "true" : "false", lit);
    return ok ? SPI_SUCCESS : SPI_ERROR_OPERATION_FAILED;
}

int rpi_spi_cleanup_device(unsigned bus, unsigned device) {
    require(spi.configured && !spi.cleaned && bus == 0 && device == 0);
    spi.cleaned = 1;
    return SPI_SUCCESS;
}

static int wait_virtual(unsigned micros) {
    require(spi.configured && !spi.cleaned && micros == 100000);
    spi.ms += micros / 1000;
    return 0;
}

static int count_message(FILE *stream, const char *message) {
    require(stream == stderr);
    ++spi.messages;
    return (int)strlen(message);
}

#define usleep wait_virtual
#define fprintf count_message
#define main upstream_main
#include "sample.c"
#undef main
#undef fprintf
#undef usleep

int main(void) {
    fputs("{\"runs\":[", stdout);
    /* Refused configuration, clean control, then each single write in order. */
    for (int fault = -1; fault <= 30; ++fault) {
        memset(&spi, 0, sizeof spi);
        spi.fault = fault;
        printf("%s{\"fault\":%d,\"writes\":[", fault == -1 ? "" : ",", fault);
        int result = upstream_main();
        printf("],\"configured\":%s,\"cleanup\":%s,\"messages\":%d,\"elapsedMs\":%u,\"exit\":%d}",
               spi.configured ? "true" : "false", spi.cleaned ? "true" : "false",
               spi.messages, spi.ms, result);
    }
    puts("]}");
    return ferror(stdout) ? 2 : 0;
}
