/* Virtual bus for an isolated QNX test guest. No physical controller access.
 * The standard I2C commands travel through the kernel to this process. */
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/resmgr.h>
#include <hw/i2c.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <errno.h>

static uint32_t transfers;
static uint32_t receipt[2];

static int report(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb) {
    (void)ocb;
    if (msg->i.nbytes != sizeof(receipt)) return EINVAL;
    receipt[0] = 0x48554238u;
    receipt[1] = transfers;
    transfers = 0;
    _IO_SET_READ_NBYTES(ctp, sizeof(receipt));
    return _RESMGR_PTR(ctp, receipt, sizeof(receipt));
}

static int command(resmgr_context_t *ctp, io_devctl_t *msg, RESMGR_OCB_T *ocb) {
    int code = iofunc_devctl_default(ctp, msg, ocb);
    if (code != _RESMGR_DEFAULT) return code;
    const size_t n = msg->i.nbytes;
    if (n > 128 || ctp->size < sizeof(msg->o) + n ||
        ctp->info.msglen < sizeof(msg->i) + n) return EINVAL;
    unsigned char *payload = (unsigned char *)(msg + 1);
    size_t reply = 0;
    if (msg->i.dcmd == DCMD_I2C_SENDRECV) {
        i2c_sendrecv_t h;
        if (n < sizeof(h)) return EINVAL;
        memcpy(&h, payload, sizeof(h));
        if (h.recv_len > n - sizeof(h) || h.send_len > n - sizeof(h)) return EINVAL;
        memset(payload + sizeof(h), 42, h.recv_len);
        reply = n;
    } else if (msg->i.dcmd == DCMD_I2C_SEND) {
        i2c_send_t h;
        if (n < sizeof(h)) return EINVAL;
        memcpy(&h, payload, sizeof(h));
        if (h.len > n - sizeof(h)) return EINVAL;
    } else return ENOTTY;
    transfers++;
    memset(&msg->o, 0, sizeof(msg->o));
    msg->o.nbytes = reply;
    return _RESMGR_PTR(ctp, &msg->o, sizeof(msg->o) + reply);
}

int main(void) {
    dispatch_t *d = dispatch_create();
    if (!d) { perror("dispatch_create"); return 2; }
    resmgr_connect_funcs_t connect;
    resmgr_io_funcs_t io;
    iofunc_attr_t attr;
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect, _RESMGR_IO_NFUNCS, &io);
    io.devctl = command;
    io.read = report;
    iofunc_attr_init(&attr, S_IFCHR | 0600, NULL, NULL);
    if (resmgr_attach(d, NULL, "/dev/hub-i2c-test", _FTYPE_ANY, 0,
                      &connect, &io, &attr) == -1) { perror("resmgr_attach"); return 2; }
    dispatch_context_t *ctx = dispatch_context_alloc(d);
    if (!ctx) return 2;
    for (;;) {
        if (!(ctx = dispatch_block(ctx))) return 2;
        dispatch_handler(ctx);
    }
}
