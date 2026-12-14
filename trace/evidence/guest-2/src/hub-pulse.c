/* QNX Hub priority replay, format HUBP1. C11. No patient or device data.
 * Scripted order, one thread, private channel. The code labels the injected
 * request for audit. The warning function only sees the two-bit tag.
 */
#if defined(HUB_REQUIRE_QNX) && !defined(__QNXNTO__)
#error "Select a QNX toolchain for this build"
#endif
#ifdef __QNXNTO__
#ifndef _QNX_SOURCE
#define _QNX_SOURCE 1
#endif
#include <sys/neutrino.h>
#include <sys/utsname.h>
#include <unistd.h>
#endif
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <inttypes.h>
#include <string.h>

enum { POLICY_CYCLE, POLICY_RECEIVE, POLICY_CHECK };
static const char *const names[] = {"cycle","receive","check"};
static void fail(const char *msg) {
    fprintf(stderr, "Replay aborted: %s\n", msg);
    exit(2);
}
static int should_warn(int pending, int active, int received) {
    return pending && active == received;
}
typedef struct { int id, tag, priority; } item;
typedef struct { unsigned paths, need, extra, miss; uint32_t digest; } stats;
#ifdef __QNXNTO__
static int chid, coid;
static void start_target(void) {
    chid = ChannelCreate(_NTO_CHF_PRIVATE | _NTO_CHF_FIXED_PRIORITY);
    if (chid == -1) { perror("ChannelCreate"); exit(2); }
    coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (coid == -1) { perror("ConnectAttach"); exit(2); }
}
static void send_item(item v) {
    if (MsgSendPulse(coid, v.priority, _PULSE_CODE_MINAVAIL + v.id, v.tag) == -1) {
        perror("MsgSendPulse"); exit(2);
    }
}
static item take_item(item expected) {
    struct _pulse p;
    if (MsgReceivePulse(chid, &p, sizeof p, NULL) == -1) {
        perror("MsgReceivePulse"); exit(2);
    }
    item v = {(int)p.code - _PULSE_CODE_MINAVAIL, p.value.sival_int, expected.priority};
    if (v.id != expected.id || v.tag != expected.tag) {
        fprintf(stderr, "Expected request %d tag %d, received %d tag %d\n",
                expected.id, expected.tag, v.id, v.tag);
        fail("pulse order or value differs");
    }
    return v;
}
#else
static void send_item(item v) { (void)v; }
static item take_item(item expected) { return expected; }
#endif

/* With two waiting and one held, four tags leave headroom. Refuse exhaustion. */
static int allocate_tag(int preferred, unsigned busy) {
    for (int i = 0; i < 4; ++i) {
        int tag = (preferred + i) % 4;
        if (!(busy & (1u << tag))) return tag;
    }
    fail("no available tag"); return -1;
}
static void run(const char *word, const char *pri, int rule, int trace, stats *out) {
    item queue[2], held = {0,0,0};
    int n = 0, issued = 0, pending = 0, active = -1, checks = 0;
    unsigned busy = 0;
    for (int j = 0; j < 20; ++j) {
        switch (word[j]) {
        case 'O': {
            if (pending || n >= 2 || issued >= 5) fail("bad open");
            active = allocate_tag(issued % 4, busy);
            if (rule != POLICY_CYCLE) busy |= 1u << active;
            int priority = pri[issued] - '0';
            ++issued;
            item v = {issued, active, priority};
            send_item(v);
            queue[n++] = v;
            pending = 1;
            break;
        }
        case 'C':
            if (!pending) fail("bad close");
            pending = 0;
            break;
        case 'D': {
            if (n == 0 || held.id) fail("bad receive");
            int pos = n == 2 && queue[1].priority > queue[0].priority ? 1 : 0;
            held = take_item(queue[pos]);
            if (n == 2 && pos == 0) queue[0] = queue[1];
            --n;
            if (rule == POLICY_RECEIVE) busy &= ~(1u << held.tag);
            break;
        }
        case 'K': {
            if (!held.id) fail("bad check");
            int want = pending && issued == held.id;
            int alert = should_warn(pending, active, held.tag);
            if (trace)
                printf("K %s %s %d %d %d %d %d %d %d %d\n",
                       pri, names[rule], j+1, held.id, issued, pending,
                       held.tag, active, want, alert);
            uint32_t code = (uint32_t)((held.id<<12) | (issued<<9) | (pending<<8) |
                                       (held.tag<<6) | (active<<4) | (want<<1) | alert);
            out->digest = (out->digest ^ code) * UINT32_C(16777619);
            out->need += want;
            out->extra += alert && !want;
            out->miss += want && !alert;
            if (rule == POLICY_CHECK) busy &= ~(1u << held.tag);
            held.id = 0;
            ++checks;
            break;
        }
        default: fail("bad operation");
        }
    }
    if (n || held.id || pending || busy || issued != 5 || checks != 5) fail("unfinished");
    out->paths++;
}

static void all_orders(int a, int b, char *word, const char *pri, int rule, stats *out) {
    int j = a+b;
    if (j == 20) { run(word,pri,rule,0,out); return; }
    int queued = (a+1)/2 - (b+1)/2;
    if (a < 10 && (a%2 || queued < 2)) {
        word[j] = a%2 ? 'C' : 'O';
        all_orders(a+1,b,word,pri,rule,out);
    }
    if (b < 10 && (b%2 || queued > 0)) {
        word[j] = b%2 ? 'K' : 'D';
        all_orders(a,b+1,word,pri,rule,out);
    }
}

int main(int argc, char **argv) {
    int all = argc == 2 && strcmp(argv[1],"--all")==0;
    if (argc != 1 && !all) fail("usage: hub-pulse [--all]");
    const char *mode = all ? "ALL" : "QUICK";
#ifdef __QNXNTO__
    struct utsname u;
    if (uname(&u) == -1) { perror("uname"); return 2; }
    start_target();
#if defined(__aarch64__)
    const char *arch = "aarch64";
#elif defined(__x86_64__)
    const char *arch = "x86_64";
#else
    const char *arch = "other";
#endif
    printf("HUBP1 %s QNX %s %s\n", mode, u.release, arch);
#else
    printf("HUBP1 %s HOST\n", mode);
#endif
    const char *cases[][2] = {
        {"11111","OCOCDOCKDOCKDOKDKDKC"},
        {"12211","OCOCDOCKDOCKDOKDKDKC"},
        {"12222","OCOCDOCKDOCKDKDOKDKC"},
        {"12222","OCOCDOCKDOCKDOKDKDKC"}
    };
    int failed = 0;
    for (int i=0; i<4; ++i) for (int r=0; r<3; ++r) {
        stats s = {0,0,0,0,UINT32_C(2166136261)};
        printf("CASE %d %s %s\n", i+1, cases[i][0], names[r]);
        run(cases[i][1],cases[i][0],r,1,&s);
        unsigned wanted_extra = i != 0 && (r == POLICY_CYCLE || (r == POLICY_RECEIVE && i != 3));
        if (s.extra != wanted_extra || s.miss || s.need != 1) failed = 1;
    }
    if (all) {
        char word[20], pri[6] = {0};
        for (int m=0; m<32; ++m) {
            for (int i=0; i<5; ++i) pri[i]=(char)('1'+((m>>(4-i))&1));
            for (int r=0; r<3; ++r) {
                stats s = {0,0,0,0,UINT32_C(2166136261)};
                all_orders(0,0,word,pri,r,&s);
                printf("P %s %s %u %u %u %u %" PRIu32 "\n",
                        pri,names[r],s.paths,s.need,s.extra,s.miss,s.digest);
                if (s.paths != 20016 || s.miss || (r == POLICY_CHECK && s.extra)) failed = 1;
            }
        }
    }
#ifdef __QNXNTO__
    if (ConnectDetach(coid) == -1 || ChannelDestroy(chid) == -1) {
        perror("channel cleanup"); return 2;
    }
#endif
    puts(failed ? "FAIL" : "END");
    if (fflush(stdout) == EOF || ferror(stdout)) return 2;
    return failed;
}
