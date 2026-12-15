/* Host-only stand-ins for fields accessed by the pinned sample library.
 * The numeric tags are private to this process. This is not a device ABI. */
#ifndef HUB_MOTORKIT_HOST_I2C_H
#define HUB_MOTORKIT_HOST_I2C_H
#include <stdint.h>
enum { I2C_ADDRFMT_7BIT = 7, DCMD_I2C_SEND = 1, DCMD_I2C_SENDRECV = 2 };
typedef struct { unsigned addr, fmt; } i2c_slave_t;
typedef struct { i2c_slave_t slave; unsigned len, stop; } i2c_send_t;
typedef struct { i2c_slave_t slave; unsigned send_len, recv_len, stop; } i2c_sendrecv_t;
#endif
