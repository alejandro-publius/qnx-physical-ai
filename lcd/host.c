/* A deterministic, in-process host double at the sample's smbus_* boundary.
 * No physical I2C endpoints, QNX service, real delays or kernel behavior here. */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <unistd.h>
#include "rpi_i2c.h"
static uint32_t stop_at,end_service,calls,rejected,octet,accepted,hash,cleanup_count,late_calls;
static int cleanup_value;
int smbus_write_byte_data(unsigned bus,uint8_t addr,uint8_t reg,const uint8_t val) {
    if(bus!=1 || addr!=0x27 || reg!=0 || calls>=8000)exit(80);
    if(cleanup_count)++late_calls;
    ++calls;
    hash=(hash^val)*16777619u;
    if(calls==stop_at){rejected=calls;octet=val;return I2C_ERROR_OPERATION_FAILED;}
    ++accepted;
    return I2C_SUCCESS;
}
int smbus_cleanup(unsigned bus) {
    if(bus!=1)exit(81);
    ++cleanup_count;
    cleanup_value=end_service?I2C_ERROR_CLEANING_UP:I2C_SUCCESS;
    return cleanup_value;
}
#define sleep(t) ((void)(t))
#define usleep(t) ((void)(t))
#define main sample_main
#include "program.c"
#undef main
#undef sleep
#undef usleep
static void one(unsigned at,unsigned end) {
    stop_at=at;end_service=end;
    calls=rejected=octet=accepted=cleanup_count=late_calls=0;
    hash=2166136261u;cleanup_value=99;
    LCD_BACKLIGHT=0;
#ifdef DEFERRED_CONTROL
    write_error=0;
#endif
    int rc=sample_main();
    printf("%u %u %u %u %u %u %08x %u %d %u %d\n",
      at,end,calls,rejected,octet,accepted,hash,cleanup_count,cleanup_value,late_calls,rc);
}
int main(int argc,char **argv) {
    if(argc==2 && strcmp(argv[1],"sweep")==0) {
        one(0,0);one(0,1);
        for(unsigned i=1;i<=7794;++i)one(i,0);
        one(44,1);one(7794,1);
    }else if(argc==3)one((unsigned)strtoul(argv[1],NULL,10),(unsigned)atoi(argv[2]));
    else return 2;
    return 0;
}
