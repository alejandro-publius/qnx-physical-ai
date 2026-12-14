// Isolated QNX resource manager. Never attach a physical controller.
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/resmgr.h>
#include <hw/i2c.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>

#define PATHNAME "/dev/hub-lcd-case"
static uint32_t fail_at,attempts,rejected,value,accepted,hash=2166136261u,receipt[6];
static int done;
static int receive(resmgr_context_t *ctp, io_devctl_t *msg, RESMGR_OCB_T *ocb) {
    int rc=iofunc_devctl_default(ctp,msg,ocb);
    if(rc!=_RESMGR_DEFAULT) return rc;
    if(msg->i.dcmd!=DCMD_I2C_SEND) return ENOTTY;
    size_t n=msg->i.nbytes;
    if(n<sizeof(i2c_send_t)+2 || n>128 || ctp->info.msglen<sizeof(msg->i)+n) return EINVAL;
    i2c_send_t h;
    const unsigned char *bytes=(const unsigned char *)(msg+1);
    memcpy(&h,bytes,sizeof(h));
    if(h.len!=2 || h.slave.addr!=0x27 || h.slave.fmt!=I2C_ADDRFMT_7BIT ||
       !h.stop || bytes[sizeof(h)]!=0) return EINVAL;
    unsigned char data=bytes[sizeof(h)+1];
    ++attempts;
    hash=(hash^data)*16777619u;
    if(attempts==fail_at) {
        rejected=attempts;
        value=data;
        return EIO;
    }
    ++accepted;
    memset(&msg->o,0,sizeof(msg->o));
    return _RESMGR_PTR(ctp,&msg->o,sizeof(msg->o));
}
static int report(resmgr_context_t *ctp,io_read_t *msg,RESMGR_OCB_T *ocb) {
    (void)ocb;
    if(msg->i.nbytes!=sizeof(receipt)) return EINVAL;
    receipt[0]=0x4c434438;receipt[1]=attempts;receipt[2]=rejected;
    receipt[3]=value;receipt[4]=accepted;receipt[5]=hash;
    done=1;
    _IO_SET_READ_NBYTES(ctp,sizeof(receipt));
    return _RESMGR_PTR(ctp,receipt,sizeof(receipt));
}
int main(int argc,char **argv) {
    if(argc!=2) return 2;
    fail_at=(uint32_t)strtoul(argv[1],NULL,10);
    if(fail_at>7794) return 2;
    dispatch_t *d=dispatch_create();
    if(!d) return 2;
    resmgr_connect_funcs_t connect;
    resmgr_io_funcs_t io;
    iofunc_attr_t attr;
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS,&connect,_RESMGR_IO_NFUNCS,&io);
    io.devctl=receive;
    io.read=report;
    iofunc_attr_init(&attr,S_IFCHR|0600,NULL,NULL);
    if(resmgr_attach(d,NULL,PATHNAME,_FTYPE_ANY,0,&connect,&io,&attr)==-1) return 2;
    dispatch_context_t *ctx=dispatch_context_alloc(d);
    while(!done) {
        if(!ctx || !(ctx=dispatch_block(ctx))) return 2;
        dispatch_handler(ctx);
    }
    return 0;
}
