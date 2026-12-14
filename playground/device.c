/*
 * A browser adapter for the exact LCD C clients.  No WASI, host calls, process
 * or QNX kernel. Transfer failures and cleanup faults are independent inputs.
 * No measurements enter this module. Results come from the C entry point.
 */
typedef unsigned char uint8_t;
typedef unsigned int uint32_t;
typedef unsigned size_t;
static unsigned strlen(const char *text) {
    unsigned length=0;
    while (*text++) ++length;
    return length;
}
/* Only the one left-justified text format used by the sample. */
static int pad_message(char *out, unsigned n, const char *format, int width, const char *src) {
    if (format[0]!='%' || format[1]!='-' || format[2]!='*' || format[3]!='s' || format[4] ||
        width<0 || (unsigned)width>=n || strlen(src)>(unsigned)width) __builtin_trap();
    for (int i=0; i<width; ++i) out[i]=*src ? *src++ : ' ';
    out[width]=0;
    return width;
}
#define snprintf pad_message
#define sleep(n) ((void)(n))
#define usleep(n) ((void)(n))
#include "rpi_i2c.h"
static struct {
    unsigned at, close, count, rejected, byte, accepted, hash, cleanups;
    int status, late, exit_code;
} out;
static uint8_t bytes[8000];
int smbus_write_byte_data(unsigned bus, uint8_t addr, uint8_t reg, uint8_t value) {
    if (bus!=1 || addr!=0x27 || reg!=0 || out.count>=sizeof bytes) __builtin_trap();
    if (out.cleanups) ++out.late;
    bytes[out.count++]=value;
    out.hash=(out.hash^value)*16777619u;
    if (out.count==out.at) {
        out.rejected=out.at;
        out.byte=value;
        return I2C_ERROR_OPERATION_FAILED;
    }
    ++out.accepted;
    return I2C_SUCCESS;
}
int smbus_cleanup(unsigned bus) {
    if (bus!=1) __builtin_trap();
    ++out.cleanups;
    out.status=out.close ? I2C_ERROR_CLEANING_UP : I2C_SUCCESS;
    return out.status;
}
#define main sample_main
#include "program.c"
#undef main

_Static_assert(sizeof out==44, "11 32-bit fields");
unsigned wire(void) {return (unsigned)bytes;}
unsigned run(unsigned at,unsigned end) {
    if (at>7794 || end>1) __builtin_trap();
    out.at=at;
    out.close=end;
    out.count=out.rejected=out.byte=out.accepted=out.cleanups=out.late=out.exit_code=0;
    out.hash=2166136261u;
    out.status=99;
    LCD_BACKLIGHT=0;
#ifdef DEFERRED_CONTROL
    write_error=0;
#endif
    out.exit_code=sample_main();
    return (unsigned)&out;
}
