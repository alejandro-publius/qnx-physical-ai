/* Portable queue semantics check. No simulated result is counted as a
 * QNX execution. The C runner accepts no external path or command. */
#include <stdio.h>
#include "policy.h"
#include "choice.h"

int main(int argc,char **argv) {
    if (argc!=16) return 2;
    for (int p=1;p<argc;p++) {
        const char *s=argv[p];
        if (strlen(s)!=3 || strspn(s,"ABC")!=3) return 3;
        for (int first=1;first<=240;first++) {
            struct owner q={0};
            int tries=0,ack=0;
            while (tries<limit(HUB_POLICY) && tries<3 && !ack) {
                int key=job_key(HUB_POLICY,first,tries);
                char cut=s[tries++];
                if (cut!='B') accept_job(&q,HUB_POLICY,(uint8_t)key);
                ack=(cut=='C');
                if (!ack && HUB_POLICY==FORGET) forget_keys(&q);
            }
            struct counts reported=q.totals;
            accept_job(&q,HUB_POLICY,(uint8_t)(first+10));
            printf("%s %d %d %d %d %d %d %d %d\n",s,first,tries,ack,
                   reported.arrivals,reported.queued,reported.ignored,reported.resets,q.totals.queued);
        }
    }
    return 0;
}
