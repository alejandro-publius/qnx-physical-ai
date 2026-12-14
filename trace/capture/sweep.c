/* Linux-only, exhaustive priority delivery check. Reuse the focused backend.
   No kernel trace is collected in the full sweep. */
#ifndef __linux__
#error "This optional sweep is for Linux only."
#endif
#define main focused_driver
#include "transport.c"
#undef main

typedef struct {unsigned paths,need,extra,miss;uint32_t digest;} counts;
static char word[21];
static void sweep(int a,int b,const char *priorities,int rule,counts *out){
    const int k=a+b;
    if(k==20){
        count=0;
        execute(0,rule,priorities,word);
        for(int j=0;j<count;j++){
            row t=rows[j];
            if(t.op!='K')continue;
            const uint32_t code=(uint32_t)((t.p.id<<12)|(t.issued<<9)|(t.pending<<8)|
                (t.p.tag<<6)|(t.active<<4)|(t.expected<<1)|t.observed);
            out->digest=(out->digest^code)*UINT32_C(16777619);
            out->need+=t.expected;
            out->extra+=t.observed&&!t.expected;
            out->miss+=!t.observed&&t.expected;
        }
        out->paths++;
        return;
    }
    const int waiting=(a+1)/2-(b+1)/2;
    if(a<10 && (a%2||waiting<2)){
        word[k]=a%2?'C':'O';
        sweep(a+1,b,priorities,rule,out);
    }
    if(b<10 && (b%2||waiting>0)){
        word[k]=b%2?'K':'D';
        sweep(a,b+1,priorities,rule,out);
    }
}
int main(int argc,char **argv){
    require(argc==2&&strlen(argv[1])==32&&strspn(argv[1],"abcdef0123456789")==32,"run id");
    nonce=argv[1];start();
    const char *names[]={"cycle","receive","check"};
    printf("HUB-SWEEP1 LINUX %s POSIX-MQ %s\n",ARCH,nonce);
    for(int mask=0;mask<32;mask++){
        char pri[6]={0};
        for(int n=0;n<5;n++)pri[n]='1'+((mask>>(4-n))&1);
        for(int r=0;r<3;r++){
            counts v={0,0,0,0,UINT32_C(2166136261)};
            sweep(0,0,pri,r,&v);
            printf("P %s %s %u %u %u %u %" PRIu32 "\n",pri,names[r],v.paths,v.need,v.extra,v.miss,v.digest);
            require(v.paths==20016 && !v.miss && (r!=CHECK||!v.extra),"bad sweep");
        }
    }
    finish();puts("END");
    return fflush(stdout)!=0||ferror(stdout)?2:0;
}
