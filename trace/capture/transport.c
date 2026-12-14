/* Hub priority transport. Every D obtains the next actual OS message.
 * IDs are for the oracle. The decision has only pending and the two tags.
 * The same single-thread script is used for the two transport backends. */
#if defined(HUB_REQUIRE_QNX) && !defined(__QNXNTO__)
#error "QNX target required"
#endif
#ifdef __QNXNTO__
#ifndef _QNX_SOURCE
#define _QNX_SOURCE 1
#endif
#include <sys/neutrino.h>
#include <sys/trace.h>
#elif defined(__linux__)
#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <mqueue.h>
#else
#error "Use Linux POSIX queues or QNX 8."
#endif
#include <sys/utsname.h>
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#if defined(__x86_64__)
#define ARCH "x86_64"
#elif defined(__aarch64__)
#define ARCH "aarch64"
#else
#error "Unsupported architecture"
#endif
static void require(int ok,const char *why){
    if(!ok){fprintf(stderr,"Stopped at %s (errno %d)\n",why,errno);exit(2);}
}
static uint64_t now(void){
    struct timespec t;
    require(clock_gettime(CLOCK_MONOTONIC,&t)==0,"clock_gettime");
    return (uint64_t)t.tv_sec*UINT64_C(1000000000)+(uint64_t)t.tv_nsec;
}
typedef struct {int id,tag,prio;} packet;
static const char *nonce;
#ifdef __QNXNTO__
#define BACKEND "QNX"
static int chid, coid, scoid=-1;
static void start(void){
    chid=ChannelCreate(_NTO_CHF_PRIVATE|_NTO_CHF_FIXED_PRIORITY);
    require(chid>=0,"ChannelCreate");
    coid=ConnectAttach(0,0,chid,_NTO_SIDE_CHANNEL,0);
    require(coid>=0,"ConnectAttach");
}
static void send_one(packet p){
    require(MsgSendPulse(coid,p.prio,_PULSE_CODE_MINAVAIL+p.id,p.tag)==0,"MsgSendPulse");
}
static packet take_one(void){
    struct _pulse p;
    require(MsgReceivePulse(chid,&p,sizeof p,NULL)==0,"MsgReceivePulse");
    if(scoid==-1)scoid=p.scoid;
    require(scoid==p.scoid,"different connection");
    /* The priority is set at send, not inferred from a received pulse. */
    return (packet){(int)p.code-_PULSE_CODE_MINAVAIL,p.value.sival_int,-1};
}
static void mark(int serial){
    char line[56];
    snprintf(line,sizeof line,"HUB%.16s_%03d",nonce,serial);
    require(TraceEvent(_NTO_TRACE_INSERTUSRSTREVENT,12,line)!=-1,"TraceEvent");
}
static void finish(void){
    require(ConnectDetach(coid)==0,"ConnectDetach");
    require(ChannelDestroy(chid)==0,"ChannelDestroy");
}
#else
#define BACKEND "LINUX"
static int scoid=-1;
static mqd_t q;
static void start(void){
    char name[64];
    snprintf(name,sizeof name,"/hub-%s",nonce);
    struct mq_attr a={.mq_flags=0,.mq_maxmsg=2,.mq_msgsize=2,.mq_curmsgs=0};
    q=mq_open(name,O_RDWR|O_NONBLOCK|O_CREAT|O_EXCL,0600,&a);
    require(q!=(mqd_t)-1,"mq_open");
    require(mq_unlink(name)==0,"mq_unlink");
}
static void send_one(packet p){
    char msg[2]={(char)p.id,(char)p.tag};
    require(mq_send(q,msg,sizeof msg,(unsigned)p.prio)==0,"mq_send");
}
static packet take_one(void){
    char msg[2];unsigned priority;
    require(mq_receive(q,msg,sizeof msg,&priority)==2,"mq_receive");
    return (packet){msg[0],msg[1],(int)priority};
}
static void mark(int serial){(void)serial;}
static void finish(void){require(mq_close(q)==0,"mq_close");}
#endif
static int warn(int pending,int current,int received){
    return pending && current==received;
}
enum { CYCLE, RECEIPT, CHECK };
typedef struct {
    int sample,rule,step;
    char op;
    packet p;
    int issued,pending,active,expected,observed;
    uint64_t begin,end;
} row;
static row rows[240];
static int count;
static void execute(int sample,int rule,const char *pri,const char *word){
    int issued=0,active=-1,pending=0;
    unsigned busy=0,received=0;
    packet held={0},sent[6]={{0}};
    for(int j=0;j<20;j++){
        int expected=-1,observed=-1;
        packet x={0};
        uint64_t begin=now();
        switch(word[j]){
        case 'O':
            require(!pending&&issued<5&&busy!=15u,"open");
            active=issued%4;
            while(busy&(1u<<active))active=(active+1)%4;
            if(rule!=CYCLE)busy|=1u<<active;
            issued++;pending=1;
            x=(packet){issued,active,pri[issued-1]-'0'};
            sent[issued]=x;
            send_one(x);
            break;
        case 'C':
            require(pending,"close");pending=0;x=sent[issued];break;
        case 'D':
            require(!held.id,"observer occupied");
            held=take_one();
            require(held.id>=1&&held.id<=issued&&!(received&(1u<<held.id)),"request id");
            received|=1u<<held.id;
            require(held.tag==sent[held.id].tag,"payload");
            if(held.prio!=-1)require(held.prio==sent[held.id].prio,"priority");
            x=held;
            if(rule==RECEIPT)busy&=~(1u<<held.tag);
            break;
        case 'K':
            require(held.id>0,"empty check");
            x=held;expected=pending&&issued==x.id;
            observed=warn(pending,active,x.tag);
            if(rule==CHECK)busy&=~(1u<<x.tag);
            held=(packet){0};break;
        default:require(0,"script");
        }
        uint64_t end=now();
        rows[count++]=(row){sample,rule,j+1,word[j],x,issued,pending,active,expected,observed,begin,end};
        mark(count);
    }
    require(!pending&&!busy&&!held.id&&received==62u,"drain");
}
int main(int argc,char **argv){
    require(argc==2&&strlen(argv[1])==32&&strspn(argv[1],"abcdef0123456789")==32,"32 hex run id");
    nonce=argv[1];
    struct utsname os;
    require(uname(&os)==0,"uname");
    const char *pri[]={"11111","12211","12222","12222"};
    const char *word[]={"OCOCDOCKDOCKDOKDKDKC","OCOCDOCKDOCKDOKDKDKC",
                        "OCOCDOCKDOCKDKDOKDKC","OCOCDOCKDOCKDOKDKDKC"};
    start();mark(0);
    for(int i=0;i<4;i++) for(int rule=0;rule<3;rule++)execute(i+1,rule,pri[i],word[i]);
    finish();
    printf("HUBT1 %s %s %s %s %ld %d %s\n",BACKEND,os.release,ARCH,os.machine,(long)getpid(),scoid,nonce);
    for(int i=0;i<count;i++){
        row r=rows[i];
        printf("E %d %d %d %c %d %d %d %d %d %d %d %d %" PRIu64 " %" PRIu64 "\n",
               r.sample,r.rule,r.step,r.op,r.p.id,r.p.tag,r.p.prio,r.issued,r.pending,r.active,
               r.expected,r.observed,r.begin,r.end);
    }
    puts("END");
    return fflush(stdout)!=0||ferror(stdout)?2:0;
}
