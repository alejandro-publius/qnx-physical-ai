/* QNX Hub. Process a synthetic notification order one event at a time.
 * An open emits one FIFO pulse. The receiver can hold it across request changes.
 * Host uses an in-memory queue. QNX mode uses a private Neutrino channel.
 * The supplied order controls execution. No scheduling latency is inferred. */
#if defined(__QNX__)
#ifndef _QNX_SOURCE
#define _QNX_SOURCE 1
#endif
#include <sys/neutrino.h>
#include <unistd.h>
#if __QNX__ < 800 || __QNX__ >= 900
#error This example targets QNX 8
#elif defined(__aarch64__)
#define TARGET "qnx8-aarch64le"
#elif defined(__x86_64__)
#define TARGET "qnx8-x86_64"
#else
#error Unsupported architecture
#endif
#else
#define TARGET "host"
#endif
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "case.h"
#include "minimum.h"

enum { MAX_REQUESTS = 16, POLICIES = 4 };
struct state {
    int current, held, next_read;
    bool open;
};

static void require(bool ok, const char *what) {
    if (!ok) { fprintf(stderr, "%s\n", what); exit(2); }
}

static unsigned evaluate(struct state s, int slots) {
    int source = (s.held - 1) % slots;
    int active = (s.current - 1) % slots;
    int source_generation = (s.held - 1) / slots;
    int active_generation = (s.current - 1) / slots;
    bool flag = s.open;
    bool slot = source == active;
    bool combined = flag && slot;
    bool versioned = combined && source_generation == active_generation;
    if (slots==HUB_POOL && s.current<=HUB_BOUND) {
        int decision=hub_should_alert(flag,slot,source_generation==active_generation);
        require(decision==(s.open && s.held==s.current),"Exported rule disagrees with live serial");
    }
    return (unsigned)flag | ((unsigned)slot << 1) |
           ((unsigned)combined << 2) | ((unsigned)versioned << 3);
}

/* Independent enumeration for small batches. Track the live serial as the
 * reference. The consumer can pick up any outstanding head before a check. */
static unsigned long long totals[1+POLICIES];
static void walk(struct state s, int n, int slots, unsigned faults) {
    if (s.next_read > n && !s.held && !s.open) {
        totals[0]++;
        for (int k=0;k<POLICIES;k++) totals[k+1] += (faults >> k) & 1u;
        return;
    }
    if (s.open || s.current < n) {
        struct state p=s;
        if (!p.open) p.current++;
        p.open=!p.open;
        walk(p,n,slots,faults);
    }
    if (s.held) {
        unsigned truth = s.open && s.current == s.held ? 15u : 0u;
        unsigned bad = evaluate(s,slots) ^ truth;
        s.held=0;
        walk(s,n,slots,faults|bad);
    } else if (s.next_read <= s.current) {
        s.held=s.next_read++;
        walk(s,n,slots,faults);
    }
}
static int number(const char *arg,int limit) {
    char *end=NULL;
    long value=strtol(arg,&end,10);
    require(*arg && !*end && value>=1 && value<=limit,"Invalid integer argument");
    return (int)value;
}

int main(int argc, char **argv) {
    struct state s={.next_read=1};
    if (argc==4 && !strcmp(argv[1],"--sweep")) {
        int n=number(argv[2],6);
        require(n>=2,"Use 2 to 6 requests");
        walk(s,n,number(argv[3],n),0);
        printf("{\"orders\":%llu,\"failures\":[%llu,%llu,%llu,%llu]}\n",
            totals[0],totals[1],totals[2],totals[3],totals[4]);
        return fflush(stdout)||ferror(stdout)?2:0;
    }
    require(argc==1 || argc==3,"Use no arguments, ORDER SLOTS or --sweep N SLOTS");
    const char *trace=argc==1?HUB_TRACE:argv[1];
    int length=(int)strlen(trace);
    require(length>=8 && length<=4*MAX_REQUESTS && length%4==0,"Bad order length");
    int n=length/4, slots=argc==1?HUB_SLOTS:number(argv[2],n);
    require(slots>=1 && slots<=n,"Bad slot count");
    int rows[MAX_REQUESTS][7]={0}, count=0;
#ifdef __QNX__
    alarm(10);
    int channel=ChannelCreate(_NTO_CHF_PRIVATE);
    require(channel>=0,"ChannelCreate failed");
    int peer=ConnectAttach(0,0,channel,_NTO_SIDE_CHANNEL,0);
    require(peer>=0,"ConnectAttach failed");
#else
    int queue[MAX_REQUESTS]={0};
#endif
    for (int step=0;step<length;step++) {
        if (trace[step]=='P') {
            if (s.open) { s.open=false; continue; }
            require(s.current<n,"Too many opens");
            s.current++; s.open=true;
#ifdef __QNX__
            require(MsgSendPulse(peer,-1,_PULSE_CODE_MINAVAIL,s.current)==0,"Send failed");
#else
            queue[s.current-1]=s.current;
#endif
        } else if (trace[step]=='R' && !s.held) {
            require(s.next_read<=s.current,"Empty pulse queue");
#ifdef __QNX__
            struct _pulse p;
            require(MsgReceivePulse(channel,&p,sizeof p,NULL)==0,"Receive failed");
            require(p.code==_PULSE_CODE_MINAVAIL,"Unexpected pulse");
            s.held=p.value.sival_int;
#else
            s.held=queue[s.next_read-1];
#endif
            require(s.held==s.next_read,"Unexpected pulse serial");
            s.next_read++;
        } else if (trace[step]=='R') {
            unsigned votes=evaluate(s,slots);
            int *row=rows[count++];
            row[0]=s.held; row[1]=s.current; row[2]=s.open;
            for (int k=0;k<POLICIES;k++) row[k+3]=(int)((votes>>k)&1u);
            s.held=0;
        } else require(false,"Unknown step");
    }
#ifdef __QNX__
    require(ConnectDetach(peer)==0 && ChannelDestroy(channel)==0,"Cleanup failed");
    alarm(0);
#endif
    require(count==n && !s.held && !s.open && s.current==n,"Incomplete order");
    printf("{\"schema\":\"hub-pulse/1\",\"target\":\"%s\",\"trace\":\"%s\",\"slots\":%d,\"checks\":[",TARGET,trace,slots);
    for(int k=0;k<count;k++){
        int *r=rows[k];
        printf("%s[%d,%d,%d,%d,%d,%d,%d]",k?",":"",r[0],r[1],r[2],r[3],r[4],r[5],r[6]);
    }
    puts("]}");
    return fflush(stdout)||ferror(stdout)?2:0;
}
