/* QNX Hub. Hold a pulse across slot reuse in a separate observer process.
 * The sender owns both leases per slot. Only the final acknowledgement of a
 * check may free one. The serial number is an oracle, never a guard input.
 * One sender, one observer, one held event, one acknowledgement in flight.
 */
#ifdef __QNXNTO__
#define _QNX_SOURCE 1
#include <sys/neutrino.h>
#include <sys/utsname.h>
#else
#ifdef HUB_REQUIRE_QNX
#error "Not a QNX toolchain"
#endif
#define _POSIX_C_SOURCE 200809L
#endif
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/wait.h>
#include <time.h>
#include <errno.h>

#ifndef HUB_SOURCE
#define HUB_SOURCE "local"
#endif
typedef unsigned long long ns;
typedef struct {int slot, generation, ticket;} Token;
typedef struct {ns sent; int serial, pressure; Token active;} Command;
typedef struct {int release, held;} Ack;
static void require(int ok, const char *why) {
    if (!ok) { fprintf(stderr, "STOP %s errno=%d\n", why, errno); _exit(2); }
}
static ns now(void) {
    struct timespec t;
    require(!clock_gettime(CLOCK_MONOTONIC,&t),"monotonic");
    return 1000000000ULL * (ns)t.tv_sec + (ns)t.tv_nsec;
}
static void pause_ms(int ms) {
    struct timespec t={0,ms*1000000L};
    while (ms && nanosleep(&t,&t)<0) require(errno==EINTR,"pause");
}
/* A bounded alternative to wrapping generations. Refuse a third outstanding
 * use of one slot. The owner retries only after a check releases a ticket. */
static int reserve(unsigned *busy) {
    for(int b=0;b<2;b++) if(!(*busy & (1u<<b))) {
        *busy |= 1u<<b;
        return b;
    }
    return -1;
}
static void checked(unsigned *busy,int b) {
    require(b>=0 && b<2 && (*busy & (1u<<b)),"unowned ticket");
    *busy &= ~(1u<<b);
}
static int leased(Token a,Token b) {return a.slot==b.slot && a.ticket==b.ticket;}
static int wraps(Token a,Token b,unsigned bits) {
    unsigned mask=(1u<<bits)-1;
    return a.slot==b.slot && (((unsigned)a.generation^(unsigned)b.generation)&mask)==0;
}

#ifdef __QNXNTO__
static int control,events,to_control,to_events,rcvid;
static void setup(void) {
    control=ChannelCreate(_NTO_CHF_FIXED_PRIORITY);
    events=ChannelCreate(_NTO_CHF_FIXED_PRIORITY);
    require(control>=0 && events>=0,"channels");
}
static void connect_sender(pid_t parent) {
    to_control=ConnectAttach(0,parent,control,_NTO_SIDE_CHANNEL,0);
    to_events=ConnectAttach(0,parent,events,_NTO_SIDE_CHANNEL,0);
    require(to_control>=0 && to_events>=0,"attach");
}
static Ack publish(Command c){
    Ack ack;
    int value=(c.active.generation<<1)|c.active.ticket;
    require(!MsgSendPulse(to_events,1,_PULSE_CODE_MINAVAIL+c.active.slot,value),"pulse");
    require(!MsgSend(to_control,&c,sizeof c,&ack,sizeof ack),"sync");
    return ack;
}
static Token observe(Command *c,pid_t sender) {
    struct _pulse p;
    struct _msg_info info;
    rcvid=MsgReceive(control,c,sizeof *c,&info);
    require(rcvid>0 && info.pid==sender && info.msglen==sizeof *c,"sender");
    require(MsgReceivePulse(events,&p,sizeof p,NULL)==0,"receive pulse");
    int v=p.value.sival_int;
    return (Token){p.code-_PULSE_CODE_MINAVAIL,v>>1,v&1};
}
static void reply(Ack a) {require(!MsgReply(rcvid,0,&a,sizeof a),"ack");}
static void close_sender(void) {ConnectDetach(to_control); ConnectDetach(to_events);}
static void finish(void) {ChannelDestroy(control); ChannelDestroy(events);}
#else
/* Host control, using POSIX pipes. These observations are never QNX rows. */
static int cmd[2],resp[2];
static void setup(void){require(pipe(cmd)==0 && pipe(resp)==0,"pipes");}
static void connect_sender(pid_t p){(void)p;close(cmd[0]);close(resp[1]);}
static Ack publish(Command c) {
    Ack a;
    require(write(cmd[1],&c,sizeof c)==sizeof c,"write command");
    require(read(resp[0],&a,sizeof a)==sizeof a,"read ack");
    return a;
}
static Token observe(Command *c,pid_t sender) {
    (void)sender;
    require(read(cmd[0],c,sizeof *c)==sizeof *c,"read command");
    return c->active;
}
static void reply(Ack a){require(write(resp[1],&a,sizeof a)==sizeof a,"write ack");}
static void close_sender(void){close(cmd[1]);close(resp[0]);}
static void finish(void){close(cmd[0]);close(resp[1]);}
#endif

static const int gaps[]={1,2,4,8,16,32,510,512};
#define COUNT ((int)(sizeof gaps/sizeof *gaps))
static void send_series(int gap) {
    unsigned busy[2]={0,0};
    int held=-1;
    for (int j=0;j<=gap;j++) {
        int slot=j%2;
        Token a={slot,1+j/2,reserve(&busy[slot])};
        require(a.ticket>=0,"early pressure");
        int pressure=(j==gap && slot==0);
        if (pressure) require(reserve(&busy[slot])==-1,"ticket collision");
        Command c={now(),41+j,pressure,a};
        Ack ack=publish(c);
        if(!j) {
            require(!ack.release && !ack.held,"first release");
            held=a.ticket;
        } else {
            require(ack.release && ack.held==(j==gap),"release order");
            checked(&busy[slot],a.ticket);
            if(ack.held) checked(&busy[0],held);
        }
    }
    require(!(busy[0]|busy[1]),"leak");
    int next=reserve(&busy[0]);
    require(next==held,"retry after acknowledgement");
    checked(&busy[0],next);
}
static void series(int gap,int delay,pid_t sender,ns base) {
    Token old={0,0,0};
    ns sent=0,received=0;
    for(int j=0;j<=gap;j++) {
        Command c;
        Token pulse=observe(&c,sender);
        ns t=now();
        require(t>=c.sent && c.sent>=base && c.serial==41+j,"sequence");
        require(pulse.slot==j%2 && pulse.generation==1+j/2 && pulse.ticket==(j>0 && j%2==0),"wire");
        require(leased(pulse,c.active) && pulse.generation==c.active.generation,"valid check");
        require(c.pressure==(j==gap && j%2==0),"pressure");
        if(!j) {old=pulse;sent=c.sent;received=t;}
        if(j==gap) {
            pause_ms(delay);
            ns done=now();
            int mask=0;
            for(unsigned b=0;b<=9;b++) mask |= wraps(old,c.active,b)<<b;
            int stale=leased(old,c.active), valid=leased(pulse,c.active);
            require(!stale && valid && done>=t,"wrong decision");
            printf("PAIR %d %d %d %d %d %d %d %d %d %d %d %llu %llu %llu %llu %llu\n",
                gap,delay,c.serial,pulse.slot,pulse.generation,old.ticket,pulse.ticket,
                mask,stale,valid,c.pressure,sent-base,received-base,c.sent-base,t-base,done-base);
        }
        reply((Ack){j>0,j==gap});
    }
}
int main(int argc,char **argv) {
    require(argc==2 && strlen(argv[1])==32 && strspn(argv[1],"0123456789abcdef")==32,"run id");
    alarm(90);
    setup();
    ns base=now();
    pid_t me=getpid(), child=fork();
    require(child>=0,"fork");
    if(!child) {
        alarm(85);
        connect_sender(me);
        for(int i=0;i<COUNT;i++) for(int k=0;k<2;k++) send_series(gaps[i]);
        close_sender();
        _exit(0);
    }
#ifdef __QNXNTO__
    struct utsname u;
    require(!uname(&u),"uname");
    printf("BRIDGE %s %s %s %s %s %ld %ld\n",u.sysname,u.release,u.machine,HUB_SOURCE,argv[1],(long)me,(long)child);
#else
    close(cmd[1]);close(resp[0]);
    printf("BRIDGE HOST - - %s %s %ld %ld\n",HUB_SOURCE,argv[1],(long)me,(long)child);
#endif
    int total=0;
    for(int i=0;i<COUNT;i++) for(int k=0;k<2;k++) {
        series(gaps[i],3*k,child,base);
        total+=gaps[i]+1;
    }
    int status;
    require(waitpid(child,&status,0)==child && WIFEXITED(status) && !WEXITSTATUS(status),"child status");
    finish();
    printf("RESULT %d %d\nEND\n",COUNT*2,total);
    return fflush(stdout)==EOF ? 2 : 0;
}
