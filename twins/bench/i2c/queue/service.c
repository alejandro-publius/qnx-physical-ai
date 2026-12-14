/* QNX 8.0. Isolated virtual I2C path only. A controlled exit on either
 * side of MsgSend leaves the application without a devctl reply. */
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/resmgr.h>
#include <sys/neutrino.h>
#include <hw/i2c.h>
#include <stdint.h>
#include <stdlib.h>
#include <unistd.h>
#include <stdio.h>
#include <string.h>
#include <errno.h>
#include "policy.h"
static int cut, queue, done;
static uint32_t delivered;
static int command(resmgr_context_t *ctx,io_devctl_t *msg,RESMGR_OCB_T *ocb) {
    int rc=iofunc_devctl_default(ctx,msg,ocb);
    if (rc!=_RESMGR_DEFAULT) return rc;
    i2c_send_t h;
    if (msg->i.dcmd!=DCMD_I2C_SEND || msg->i.nbytes<sizeof(h)+2 ||
        ctx->info.msglen<sizeof(msg->i)+sizeof(h)+2) return EINVAL;
    const unsigned char *buf=(const unsigned char *)(msg+1);
    memcpy(&h,buf,sizeof(h));
    if (h.slave.addr!=0x48 || h.len!=2 || buf[sizeof(h)]!=0x21) return EINVAL;
    struct request req={JOB,buf[sizeof(h)+1]};
    struct counts receipt;
    if (cut=='B') _exit(11);
    if (MsgSend(queue,&req,sizeof(req),&receipt,sizeof(receipt))!=0) _exit(25);
    if (cut=='A') _exit(12);
    delivered++;
    memset(&msg->o,0,sizeof(msg->o));
    return _RESMGR_PTR(ctx,&msg->o,sizeof(msg->o));
}
static int report(resmgr_context_t *ctx,io_read_t *msg,RESMGR_OCB_T *ocb) {
    (void)ocb;
    if (msg->i.nbytes!=sizeof(delivered)) return EINVAL;
    done=1;
    _IO_SET_READ_NBYTES(ctx,sizeof(delivered));
    return _RESMGR_PTR(ctx,&delivered,sizeof(delivered));
}
int main(int argc,char **argv) {
    if (argc!=4 || !strchr("BAC",argv[1][0])) return 2;
    cut=argv[1][0];
    queue=ConnectAttach(0,atoi(argv[2]),atoi(argv[3]),_NTO_SIDE_CHANNEL,0);
    if (queue<0) return 3;
    dispatch_t *d=dispatch_create();
    if (!d) return 4;
    resmgr_connect_funcs_t connect;
    resmgr_io_funcs_t io;
    iofunc_attr_t attr;
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS,&connect,_RESMGR_IO_NFUNCS,&io);
    io.devctl=command;
    io.read=report;
    iofunc_attr_init(&attr,S_IFCHR|0600,NULL,NULL);
    if (resmgr_attach(d,NULL,"/dev/hub-ticket-test",_FTYPE_ANY,0,&connect,&io,&attr)<0) return 5;
    dispatch_context_t *ctx=dispatch_context_alloc(d);
    if (!ctx) return 6;
    while (!done) {
        if (!(ctx=dispatch_block(ctx))) return 7;
        dispatch_handler(ctx);
    }
    return 0;
}
