// Compiles one complete, unmodified source file per executable. Only its external
// I/O is substituted. The device cannot open a real bus or install handlers.
#ifdef __wasm__
typedef unsigned char uint8_t;
typedef unsigned short uint16_t;
typedef unsigned int uint32_t;
#define bool _Bool
#define true 1
#define false 0
#define NULL ((void *)0)
struct sigaction { void (*sa_handler)(int); };
#else
#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdbool.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#endif
#include <rpi_i2c.h>

#define SLOTS 6
#define INPUT_BYTES (2+7*SLOTS)
#define OUTPUT_BYTES (8+8*SLOTS)
static uint8_t input[INPUT_BYTES], output[OUTPUT_BYTES];
static int current, command_count;
static void sleep_hook(unsigned t);

// The sample's only value-bearing format has two promoted floats.
// Capture the values before printf rounds them to two decimal places.
static int sample_print(const char *fmt, ...) {
    if (fmt[0]!='T'||fmt[1]!='e'||fmt[2]!='m'||fmt[3]!='p') return 0;
    if (current<0 || current>=SLOTS) { output[7]=1; return 0; }
    __builtin_va_list ap;
    __builtin_va_start(ap,fmt);
    for (unsigned j=0;j<2;j++) {
        union {float value; uint32_t bits;} v;
        v.value=(float)__builtin_va_arg(ap,double);
        for (int k=0;k<4;k++) output[8+current*8+j*4+k]=(uint8_t)(v.bits>>(8*k));
    }
    __builtin_va_end(ap);
    if (output[4]&(1u<<current)) output[7]=2;
    output[4]|=1u<<current;
    return 0;
}
#define main sample_main
#define printf sample_print
#define usleep sleep_hook
#define sigaction(sig,sa,old) ((void)(sa))
#ifndef SAMPLE_FILE
#define SAMPLE_FILE "original.c"
#endif
#include SAMPLE_FILE
#undef sigaction
#undef usleep
#undef printf
#undef main

static void sleep_hook(unsigned t) {
    // End the test at the same loop boundary as a normal termination request.
    if (t==500000 && current+1>=input[0]) { running=false; output[5]=1; }
}
int smbus_write_block(unsigned bus,uint8_t addr,const uint8_t *p,uint8_t n) {
    if (bus!=1||addr!=0x44||n!=2) { output[7]=3; return -3; }
    if (command_count<2) {
        if (p[0]!=0x30||p[1]!=(command_count==0?0x93:0xa2)) output[7]=4;
        ++command_count;
        output[6]=(uint8_t)command_count;
        return (input[1]&3)==command_count ? I2C_ERROR_OPERATION_FAILED : 0;
    }
    ++current;
    if (current>=input[0]||p[0]!=0x2c||p[1]!=6) {
        output[7]=5; running=false; return -3;
    }
    ++output[1];
    return input[2+7*current]==1 ? I2C_ERROR_OPERATION_FAILED : 0;
}
int smbus_read_block(unsigned bus,uint8_t addr,uint8_t *data,uint8_t n) {
    if(bus!=1||addr!=0x44||n!=6||current<0||current>=input[0]) {
        output[7]=6; return -3;
    }
    ++output[2];
    if(input[2+7*current]==2) return I2C_ERROR_OPERATION_FAILED;
    for(int i=0;i<6;i++) data[i]=input[3+7*current+i];
    return 0;
}
int smbus_cleanup(unsigned bus) {
    if (bus!=1) output[7]=7;
    ++output[3];
    // This tests what the caller does given a reported cleanup error.
    return input[1]&4 ? I2C_ERROR_CLEANING_UP : 0;
}

uint8_t *request(void) { return input; }
uint8_t *run(void) {
    for(int i=0;i<OUTPUT_BYTES;i++) output[i]=0;
    if(input[0]<1||input[0]>6) { output[7]=8; return output; }
    current=-1; command_count=0; running=true;
    output[0]=(uint8_t)sample_main();
    return output;
}
#ifndef __wasm__
int main(void) {
    if(sizeof(float)!=4) return 2;
    size_t n;
    while((n=fread(input,1,INPUT_BYTES,stdin))!=0) {
        if(n!=INPUT_BYTES || fwrite(run(),1,OUTPUT_BYTES,stdout)!=OUTPUT_BYTES) return 3;
        if(output[7]) return 4;
    }
    return ferror(stdin)||fflush(stdout)!=0;
}
#endif
