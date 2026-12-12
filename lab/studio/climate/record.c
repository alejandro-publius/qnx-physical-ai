/* Exercise the pinned sample twice per frame, with and without a CRC check
 * at the virtual I2C boundary. Keep the sample's diagnostics out of stdout. */
#ifndef _POSIX_C_SOURCE
#define _POSIX_C_SOURCE 200809L
#endif
#include <errno.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

static int sample_log(const char *format, ...) {
    (void)format;
    return 0;
}

#define printf sample_log
#define main upstream_main
#include "sample.c"
#undef main
#undef printf

static void require(int ok) {
    if (!ok) {
        fputs("Unexpected SHT3x transaction or reading\n", stderr);
        exit(2);
    }
}

/* Sensirion SHT3x-DIS table 20. Each word starts a new CRC. */
static uint8_t crc8(const uint8_t *word) {
    uint8_t crc = 0xff;
    for (int i = 0; i < 2; ++i) {
        crc ^= word[i];
        for (int j = 0; j < 8; ++j)
            crc = (uint8_t)((crc << 1) ^ ((crc & 0x80) ? 0x31 : 0));
    }
    return crc;
}

static enum { BREAK, BREAK_WAIT, RESET, RESET_WAIT, MEASURE, MEASURE_WAIT, READ, DONE } step;
static enum fault { NONE, WRITE_FAILED, READ_FAILED } failure;
static uint8_t frame[6];
static int guarding;

int smbus_write_block(unsigned bus, uint8_t address, const uint8_t *bytes, uint8_t size) {
    require(bus == 1 && address == 0x44 && size == 2);
    int cmd = bytes[0] * 256 + bytes[1];
    if (step == BREAK) {
        require(cmd == 0x3093);
        step = BREAK_WAIT;
    } else if (step == RESET) {
        require(cmd == 0x30a2);
        step = RESET_WAIT;
    } else {
        require(step == MEASURE && cmd == 0x2c06);
        if (failure == WRITE_FAILED) {
            step = DONE;
            return EIO;
        }
        step = MEASURE_WAIT;
    }
    return I2C_SUCCESS;
}

void climate_wait(unsigned microseconds) {
    require(step == BREAK_WAIT || step == RESET_WAIT || step == MEASURE_WAIT);
    require(microseconds == (step == MEASURE_WAIT ? 15000u : 1000u));
    step = step == BREAK_WAIT ? RESET : step == RESET_WAIT ? MEASURE : READ;
}

int smbus_read_block(unsigned bus, uint8_t address, uint8_t *bytes, uint8_t size) {
    require(step == READ && bus == 1 && address == 0x44 && size == sizeof frame);
    step = DONE;
    if (failure == READ_FAILED) return EIO;
    memcpy(bytes, frame, sizeof frame);
    if (guarding && (crc8(bytes) != bytes[2] || crc8(bytes + 3) != bytes[5])) return EIO;
    return I2C_SUCCESS;
}

int smbus_cleanup(unsigned bus) {
    require(bus == 1);
    return I2C_SUCCESS;
}

static void capture(int check_crc) {
    step = MEASURE;
    guarding = check_crc;
    SHT3XData value = sht3x_read();
    require(step == DONE && (value.valid == 0 || value.valid == 1));
    if (!value.valid) {
        fputs("null", stdout);
        return;
    }
    require(isfinite(value.temperature) && isfinite(value.humidity));
    printf("[%ld,%ld]", lround(value.temperature * 1000.0), lround(value.humidity * 1000.0));
}

static const uint8_t room[] = {0x66, 0x66, 0x93, 0x80, 0x00, 0xa2};

static void record(const char *mode, const uint8_t *input, int bit, enum fault fault) {
    failure = fault;
    memcpy(frame, input, sizeof frame);
    printf("{\"mode\":\"%s\",", mode);
    if (bit >= 0) {
        frame[bit / 8] ^= 0x80u >> (bit % 8);
        printf("\"bit\":%d,", bit);
    }
    if (failure == NONE) {
        fputs("\"frame\":[", stdout);
        for (int i = 0; i < 6; ++i) printf("%s%u", i ? "," : "", (unsigned)frame[i]);
        printf("],\"computed\":[%u,%u],", (unsigned)crc8(frame), (unsigned)crc8(frame + 3));
    } else {
        fputs("\"frame\":null,\"computed\":null,", stdout);
    }
    fputs("\"sample\":", stdout);
    capture(0);
    fputs(",\"guarded\":", stdout);
    capture(1);
    putchar('}');
}

int main(void) {
    require(sht3x_init() == 0 && step == MEASURE);
    fputs("{\"flips\":[", stdout);
    for (int bit = 0; bit < 48; ++bit) {
        if (bit) putchar(',');
        record("flip", room, bit, NONE);
    }
    fputs("],\"controls\":[", stdout);
    record("clean", room, -1, NONE);
    putchar(',');
    record("fresh", (uint8_t[]){0x6e, 0x66, 0xa4, 0x80, 0x00, 0xa2}, -1, NONE);
    putchar(',');
    record("vector", (uint8_t[]){0xbe, 0xef, 0x92, 0xbe, 0xef, 0x92}, -1, NONE);
    putchar(',');
    record("limits", (uint8_t[]){0x00, 0x00, 0x81, 0xff, 0xff, 0xac}, -1, NONE);
    putchar(',');
    record("write", room, -1, WRITE_FAILED);
    putchar(',');
    record("read", room, -1, READ_FAILED);
    putchar(',');
    record("recovery", room, -1, NONE);
    puts("]}");
    return ferror(stdout) ? 2 : 0;
}
