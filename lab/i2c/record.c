/* exercise the public PCA9685 C client with a byte-addressable virtual bus */
#include "pca9685.h"
#include "rpi_i2c.h"
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <string.h>

static unsigned char registers[256];
static int calls, fail_at, waits, cleaned, verbose, last_size, last_reg;

static void require(int good) {
    if (!good) {
        fputs("Unexpected bus request or result\n", stderr);
        exit(2);
    }
}

static int transfer(int bus, int address, int reg, const uint8_t *data, int length, int reading) {
    require(bus == 1 && address == 64 && reg >= 0 && reg <= 256 - length);
    require(length == 4 || length == 1);
    int refused = ++calls == fail_at;
    last_size = length;
    last_reg = reg;
    if (verbose) {
        printf("%s{\"op\":\"%s\",\"reg\":%d,\"ok\":%s,\"bytes\":[",
            calls == 1 ? "" : ",", reading ? "read" : "write", reg, refused ? "false" : "true");
        if (!(refused && reading))
            for (int i=0; i<length; ++i) printf("%s%u", i ? "," : "", (unsigned)data[i]);
        fputs("]}", stdout);
    }
    if (refused) return EIO;
    if (!reading) memcpy(&registers[reg], data, length);
    return 0;
}
int smbus_write_block_data(int bus, int address, int reg, const uint8_t *data, int length) {
    return transfer(bus,address,reg,data,length,0);
}
int smbus_write_byte_data(int bus, int address, int reg, uint8_t value) {
    return transfer(bus,address,reg,&value,1,0);
}
int smbus_read_byte_data(int bus, int address, int reg, uint8_t *value) {
    require(reg>=0 && reg<256);
    int status=transfer(bus,address,reg,&registers[reg],1,1);
    if (!status) *value=registers[reg];
    return status;
}
void smbus_cleanup(int bus) {
    require(bus == 1);
    ++cleaned;
}
void hub_wait(unsigned micros) {
    require(micros == 5000);
    ++waits;
}

int main(void) {
    pwm_driver_pca9685_t driver;
    verbose=1;
    for (int n=0; n<=5; ++n) {
        memset(registers,0,sizeof registers);
        calls=waits=cleaned=0;
        fail_at=n;
        printf("{\"failAt\":%d,\"transfers\":[",n);
        int rc=pwm_driver_pca9685_init(&driver,1,64);
        require(rc==0 || rc==EIO);
        printf("],\"result\":\"%s\",\"waits\":%d,\"cleanupCalls\":%d,\"busField\":%d}\n",
                rc==0 ? "OK" : "EIO",waits,cleaned,driver.i2c_bus);
    }

    /* A fresh successful initialization for the channel sweep. Set each
       12-bit edge in turn, pairing it with its complement. On rejection
       ensure the previously accepted state remains unchanged. */
    verbose=0;
    fail_at=0;
    calls=0;
    require(!pwm_driver_pca9685_init(&driver,1,64));
    unsigned checked=0;
    for (int pin=0; pin<16; ++pin) {
        int reg=6+pin*4;
        for (int on=0; on<4096; ++on) {
            int off=4095-on;
            for (int refuse=0; refuse<2; ++refuse) {
                unsigned char before[256];
                memcpy(before,registers,sizeof before);
                fail_at=refuse;
                calls=0;
                int status=pwm_driver_pca9685_set_pwm(&driver,pin,refuse?off:on,refuse?on:off);
                require(calls==1 && last_size==4 && last_reg==reg);
                require(status==(refuse ? EIO : 0));
                if (!refuse) {
                    before[reg]=on%256;
                    before[reg+1]=on/256;
                    before[reg+2]=off%256;
                    before[reg+3]=off/256;
                }
                require(!memcmp(before,registers,sizeof before));
                ++checked;
            }
        }
    }
    calls=0;
    for (int i=16; i<=255; ++i)
        require(pwm_driver_pca9685_set_pwm(&driver,i,0,1)==EINVAL && calls==0);
    printf("{\"channelChecks\":%u,\"rejectedIndices\":240}\n",checked);
    return ferror(stdout) ? 2 : 0;
}
