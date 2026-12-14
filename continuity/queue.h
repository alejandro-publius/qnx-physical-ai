/* A bounded, single-writer work queue. The job record IS the queued work.
 * Reopen the file after process exit. No power-loss or physical-output claim. */
#ifndef HUB_RECOVERY_QUEUE
#define HUB_RECOVERY_QUEUE
#include <stdint.h>
#include <errno.h>
#include <stddef.h>
#include <stdlib.h>
#include <unistd.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#define CHECK(x) do { if(!(x)) {fprintf(stderr,"CHECK-queue %d %d\n",__LINE__,errno);_exit(94);} } while(0)
enum { WORK=1, SEEN=2, INSERTED=0, REPEAT=1, CONFLICT=2 };
struct request {uint32_t id, payload;};
struct book {uint32_t words[16][4]; int count, trimmed;};
static uint32_t checkword(uint32_t type,uint32_t key,uint32_t content){
    return 0x4a4f4221u ^ (type*2654435761u) ^ (key*7919u) ^ content;
}
static void append_record(int fd,uint32_t type,struct request q,int partial){
    const uint32_t words[]={type,q.id,q.payload,checkword(type,q.id,q.payload)};
    size_t bytes=partial?7:sizeof words;
    CHECK(lseek(fd,0,SEEK_END)>=0);
    CHECK(write(fd,words,bytes)==(ssize_t)bytes);
}
/* An incomplete final record is the only data we may discard. Refuse a
 * malformed full record. The fixture uses same-machine, native-endian words. */
static int reload(int fd,struct book *b,int repair){
    struct stat st;
    if(fstat(fd,&st)!=0||st.st_size<0||st.st_size>(off_t)sizeof b->words)return -1;
    const size_t size=sizeof b->words[0];
    b->count=(int)(st.st_size/size);
    b->trimmed=(int)(st.st_size%size);
    CHECK(lseek(fd,0,SEEK_SET)==0);
    for(int i=0;i<b->count;i++){
        uint32_t *w=b->words[i];
        if(read(fd,w,size)!=(ssize_t)size||(w[0]!=SEEN&&w[0]!=WORK)||
           !w[1]||w[3]!=checkword(w[0],w[1],w[2]))return -1;
    }
    if(repair&&b->trimmed&&ftruncate(fd,st.st_size-b->trimmed)!=0)return -1;
    return 0;
}
static int lookup(const struct book *b,int type,struct request req){
    for(int i=0;i<b->count;i++){
        const uint32_t *r=b->words[i];
        if(r[0]==(uint32_t)type&&r[1]==req.id)
            return r[2]==req.payload?REPEAT:CONFLICT;
    }
    return INSERTED;
}
static void stop_here(char cut,char point){
    const char *cuts="ITQR";
    if(cut==point)_exit(60+(int)(strchr(cuts,point)-cuts));
}
/* Both split designs can fail. A tag before the work can suppress a missing
 * job. A tag after the work can leave an unmarked job. */
static int split_enqueue(int fd,const struct book *b,struct request q,char cut,int early){
    int known=lookup(b,SEEN,q);
    if(known){if(cut!='C')_exit(64);return known;}
    if(early)append_record(fd,SEEN,q,0);
    stop_here(cut,'I');
    append_record(fd,WORK,q,cut=='T');
    stop_here(cut,'T');
    stop_here(cut,'Q');
    if(!early)append_record(fd,SEEN,q,0);
    stop_here(cut,'R');
    return INSERTED;
}
#endif
