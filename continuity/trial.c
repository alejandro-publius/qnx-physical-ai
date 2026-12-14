/* One client, isolated processes, no request retries hidden in the transport.
 * Each worker opens the queue by name. The parent never passes an open queue
 * descriptor to a worker or uses the post-run observations to decide a retry. */
#include <sys/types.h>
#include <sys/wait.h>
#include "queue.h"
#include "candidate.h"
#ifdef __QNXNTO__
#include <sys/neutrino.h>
#endif
struct obs {int pid,phase,reply,err,jobs,tail,records;};
static int process(const char *path,int mode,char cut,struct request q){
    int fd=open(path,O_RDWR);
    struct book b;
    CHECK(fd>=0 && !reload(fd,&b,1));
    int code=mode==2?enqueue(fd,&b,q,cut):split_enqueue(fd,&b,q,cut,mode==0);
    CHECK(close(fd)==0);
    return code;
}
static struct obs exchange(const char *path,int mode,char cut,struct request q){
    int down[2],up[2];
    CHECK(pipe(up)==0);
#ifndef __QNXNTO__
    CHECK(pipe(down)==0);
#else
    (void)down;
#endif
    pid_t child=fork();
    CHECK(child>=0);
    if(!child){
        close(up[0]);
        struct request received={0,0};
#ifdef __QNXNTO__
        int ch=ChannelCreate(0);
        CHECK(ch>=0 && write(up[1],&ch,sizeof ch)==sizeof ch);
        close(up[1]);
        rcvid_t rc;
        do {rc=MsgReceive(ch,&received,sizeof received,NULL);} while(rc==0);
        CHECK(rc>0);
        int result=process(path,mode,cut,received);
        CHECK(MsgReply(rc,0,&result,sizeof result)==0);
#else
        close(down[1]);
        CHECK(read(down[0],&received,sizeof received)==sizeof received);
        int result=process(path,mode,cut,received);
        CHECK(write(up[1],&result,sizeof result)==sizeof result);
#endif
        _exit(0);
    }
    close(up[1]);
    int reply=-1,err=0;
#ifdef __QNXNTO__
    int ch;
    CHECK(read(up[0],&ch,sizeof ch)==sizeof ch);
    int co=ConnectAttach(0,child,ch,_NTO_SIDE_CHANNEL,0);
    CHECK(co>=0);
    int ret=MsgSend(co,&q,sizeof q,&reply,sizeof reply);
    if(ret==-1){err=errno;reply=-1;}else CHECK(ret==0);
    (void)ConnectDetach(co);
#else
    close(down[0]);
    CHECK(write(down[1],&q,sizeof q)==sizeof q);
    close(down[1]);
    ssize_t n=read(up[0],&reply,sizeof reply);
    CHECK(n==0||n==sizeof reply);
    if(n==0){err=0;reply=-1;}
#endif
    close(up[0]);
    int status=0;
    CHECK(waitpid(child,&status,0)==child&&WIFEXITED(status));
    int phase=WEXITSTATUS(status);
    if(cut=='C')CHECK(phase==0 && reply>=0 && reply<=CONFLICT && !err);
    else{
        const char *cuts="ITQR";
        CHECK((phase==60+(int)(strchr(cuts,cut)-cuts)||phase==64)&&reply==-1);
#ifdef __QNXNTO__
        CHECK(err>0);
#endif
    }
    /* Read only after the worker has ended. Do not trim the partial tail. */
    struct book b;
    int fd=open(path,O_RDONLY),jobs=0;
    CHECK(fd>=0 && !reload(fd,&b,0) && close(fd)==0);
    for(int i=0;i<b.count;i++)if(b.words[i][0]==WORK&&b.words[i][1]==q.id)jobs++;
    return (struct obs){(int)child,phase,reply,err,jobs,b.trimmed,b.count};
}
static int count_matches(struct book *b,struct request q){
    int total=0;
    for(int i=0;i<b->count;i++){
        uint32_t *r=b->words[i];
        if(r[0]==WORK&&r[1]==q.id&&r[2]==q.payload)total++;
    }
    return total;
}
static void sample(const char *file,int mode,const char *path,unsigned id){
    int fd=open(file,O_RDWR|O_TRUNC);
    struct request prev={id-1,17},job={id,523},conflict={id,901},other={id+1,50};
    CHECK(fd>=0);
    append_record(fd,WORK,prev,0);
    CHECK(close(fd)==0);
    struct obs obs[6];
    size_t len=strlen(path);
    for(size_t i=0;i<len;i++)obs[i]=exchange(file,mode,path[i],job);
    obs[len]=exchange(file,mode,'C',conflict);
    obs[len+1]=exchange(file,mode,'C',other);
    struct book b;
    fd=open(file,O_RDONLY);
    CHECK(fd>=0 && !reload(fd,&b,0) && b.trimmed==0 && close(fd)==0);
    printf("CASE %d %s %u",mode,path,id);
    for(size_t i=0;i<len+2;i++){
        struct obs a=obs[i];
        printf(" %d,%d,%d,%d,%d,%d,%d",a.pid,a.phase,a.reply,a.err,a.jobs,a.tail,a.records);
    }
    printf(" %d,%d,%d,%d\n",count_matches(&b,prev),count_matches(&b,job),count_matches(&b,conflict),count_matches(&b,other));
    fflush(stdout);
}
int main(int argc,char **argv){
    CHECK(argc>=3 && (argc==3 || argc==4));
    unsigned id=(unsigned)strtoul(argv[1],NULL,10);
    CHECK(id>1&&id<1000000&&(!strcmp(argv[2],"forward")||!strcmp(argv[2],"reverse")));
    int rev=!strcmp(argv[2],"reverse");
    char file[]="/tmp/hub-order-XXXXXX";
    int fd=mkstemp(file);
    CHECK(fd>=0);
    /* A complete but malformed slot must fail, not silently disappear. */
    uint32_t bad[4]={WORK,id,523,0};
    struct book b;
    CHECK(write(fd,bad,sizeof bad)==sizeof bad&&reload(fd,&b,1)==-1);
    CHECK(close(fd)==0);
    alarm(320);
#ifdef __QNXNTO__
    puts("QUEUE qnx-msgsend 16 bad-record-rejected");
#else
    puts("QUEUE host-pipe 16 bad-record-rejected");
#endif
    int total=0;
    char paths[85][5]={{0}};
    for(int depth=0;depth<=3;depth++){
        for(int v=0;v<(1<<(2*depth));v++){
            char *s=paths[total++];
            for(int i=0;i<depth;i++)s[i]="ITQR"[(v>>(2*(depth-i-1)))&3];
            s[depth]='C';s[depth+1]='\0';
        }
    }
    CHECK(total==85);
    int trials=0;
    for(int k=0;k<total;k++){
        int i=rev?total-1-k:k;
        if(argc==4&&strcmp(argv[3],paths[i]))continue;
        for(int t=0;t<3;t++){
            sample(file,(i+(rev?2-t:t))%3,paths[i],id);
            trials++;
        }
    }
    CHECK(unlink(file)==0&&trials>0);
    printf("FINISHED %d\n",trials);
    return 0;
}
