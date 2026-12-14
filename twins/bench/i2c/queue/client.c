/* One test process, a separate queue process and one or more disposable
 * QNX I2C resource managers. The client gets no queue receipt on an error.
 * Only the observer samples counts, after the policy has finished. */
#include <sys/neutrino.h>
#include <sys/wait.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <hw/i2c.h>
#include <devctl.h>
#include <errno.h>
#include <fcntl.h>
#include <stdlib.h>
#include <stdio.h>
#include <pthread.h>
#include <unistd.h>
#include <process.h>
#include "policy.h"
#include "rpi_i2c.h"
#define CHECK(expr) do { if (!(expr)) { fprintf(stderr,"CHECK-queue line=%d errno=%d\n",__LINE__,errno); exit(77); } } while (0)
#define DEVICE "/dev/hub-ticket-test"
#define SERVICE "/system/bin/hub-case-queue"
static int raw_status, calls;
static int client_open(const char *name,int flags) {
    CHECK(!strcmp(name,"/dev/i2c1") && flags==O_RDWR);
    return open(DEVICE,flags);
}
static int observed(int fd,int op,void *buf,size_t len,int *out) {
    CHECK(op==DCMD_I2C_SEND);
    ++calls;
    return raw_status=devctl(fd,op,buf,len,out);
}
#define open client_open
#define devctl observed
#define perror(s) ((void)0)
#define fprintf(...) ((void)0)
#include "rpi_i2c.c"
#undef fprintf
#undef perror
#undef devctl
#undef open

static void run_owner(int policy,int pipefd) {
    struct owner q={0};
    int ch=ChannelCreate(0);
    CHECK(ch>=0 && write(pipefd,&ch,sizeof(ch))==sizeof(ch));
    close(pipefd);
    for (;;) {
        union { struct request req; struct _pulse pulse; } in;
        int rcvid=MsgReceive(ch,&in,sizeof(in),NULL);
        if (rcvid==0) continue;
        CHECK(rcvid>0);
        int op=in.req.op;
        if (op==JOB) {
            CHECK(in.req.key>0 && in.req.key<=255);
            accept_job(&q,policy,(uint8_t)in.req.key);
        } else if (op==RESET) forget_keys(&q);
        else CHECK(op==STATS || op==QUIT);
        CHECK(MsgReply(rcvid,0,&q.totals,sizeof(q.totals))==0);
        if (op==QUIT) break;
    }
    _exit(0);
}
static struct counts admin(int connection,int op) {
    struct request r={op,0};
    struct counts c;
    CHECK(MsgSend(connection,&r,sizeof(r),&c,sizeof(c))==0);
    return c;
}
static void wait_path(int up) {
    struct stat st;
    for (int i=0;i<500;i++) {
        int rc=stat(DEVICE,&st);
        if ((up && !rc) || (!up && rc<0 && errno==ENOENT)) return;
        CHECK(!rc || errno==ESRCH || errno==ENOENT || errno==EINTR);
        usleep(10000);
    }
    CHECK(0);
}
static void joined(pid_t pid,int code) {
    int st;
    CHECK(waitpid(pid,&st,0)==pid && WIFEXITED(st) && WEXITSTATUS(st)==code);
}
static void transfer(char when,int key,pid_t owner,int chid,int *raw,int *app,int *cleanup) {
    char p[24],c[24],mode[]={when,0};
    snprintf(p,sizeof(p),"%d",(int)owner);
    snprintf(c,sizeof(c),"%d",chid);
    wait_path(0);
    pid_t srv=spawnl(P_NOWAIT,SERVICE,"hub-case-queue",mode,p,c,(char*)NULL);
    CHECK(srv>0);
    wait_path(1);
    calls=0;
    *app=smbus_write_byte_data(1,0x48,0x21,(uint8_t)key);
    CHECK(calls==1);
    *raw=raw_status;
    if (when!='C') joined(srv,when=='B'?11:12);
    *cleanup=smbus_cleanup(1);
    CHECK(smbus_fd[1]==-1);
    if (when=='C') {
        uint32_t received=0;
        int fd=open(DEVICE,O_RDONLY);
        CHECK(fd>=0 && read(fd,&received,sizeof(received))==sizeof(received) && received==1);
        (void)close(fd);
        joined(srv,0);
    }
    wait_path(0);
}
int main(int argc,char **argv) {
    alarm(35);
    CHECK(argc==4);
    int policy=atoi(argv[1]),first=atoi(argv[3]);
    const char *path=argv[2];
    CHECK(policy>=0 && policy<POLICY_COUNT && first>=1 && first<=240);
    CHECK(strlen(path)==3 && strspn(path,"BAC")==3);
    int fds[2],ch;
    CHECK(pipe(fds)==0);
    pid_t owner=fork();
    CHECK(owner>=0);
    if (owner==0) { close(fds[0]); run_owner(policy,fds[1]); }
    close(fds[1]);
    CHECK(read(fds[0],&ch,sizeof(ch))==sizeof(ch));
    close(fds[0]);
    int admin_id=ConnectAttach(0,owner,ch,_NTO_SIDE_CHANNEL,0);
    CHECK(admin_id>=0);
    int n=0,raw[3],app[3],clean[3],keys[3];
    while (n<limit(policy)) {
        int i=n++;
        keys[i]=job_key(policy,first,i);
        transfer(path[i],keys[i],owner,ch,&raw[i],&app[i],&clean[i]);
        if (app[i]==I2C_SUCCESS) break;
        if (policy==FORGET) (void)admin(admin_id,RESET);
    }
    struct counts r=admin(admin_id,STATS);
    int rt,at,ct;
    /* The different job prevents a drop-all "fix" from passing. */
    transfer('C',first+10,owner,ch,&rt,&at,&ct);
    CHECK(!rt && !at && !ct);
    struct counts final=admin(admin_id,QUIT);
    joined(owner,0);
    printf("JOB %d %s %d %d",policy,path,first,n);
    for (int j=0;j<n;j++) printf(" %d,%d,%d,%d",keys[j],raw[j],app[j],clean[j]);
    printf(" %d %d %d %d %d\n",r.arrivals,r.queued,r.ignored,r.resets,final.queued);
    return 0;
}
