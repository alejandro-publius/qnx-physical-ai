/* Use the unmodified sender, event and acknowledgement transports. The
 * observer prints decisions, never expected answers. verify.mjs scores them. */
#define main bridge_original_main
#include "../../../trace/examples/fifo/src/bridge.c"
#undef main

#ifdef __QNXNTO__
#include <sys/syspage.h>
#if !defined(__x86_64__)
#error "Use QNX x86_64 for this two-boot comparison"
#endif
#endif

enum { LAST = 2050 };
enum owner { CORRECT, EARLY, ASSUME_RELEASE, IGNORE_RELEASE, OWNERS };
static ns observed[2];

/* Every rule sees the same two real tokens. No rule can read the request
 * number, the expected answer, or the result of any other rule. */
static void decisions(Token event, Token active) {
    printf("%d%d%d%d%d%d%d",
        leased(event, active),
        event.slot == active.slot,
        event.ticket == active.ticket,
        wraps(event, active, 8),
        wraps(event, active, 9),
        wraps(event, active, 10),
        0); /* A quiet observer drops even the current pulse. */
}

static void identity(pid_t sender) {
    Token held = {0,0,0};
    for (int gap = 0; gap <= LAST; ++gap) {
        Command c;
        Token current = observe(&c, sender);
        require(c.serial == 41 + gap && c.pressure == (gap == LAST), "identity order");
        require(current.slot == c.active.slot && current.ticket == c.active.ticket &&
            current.generation == c.active.generation, "identity wire");
        if (gap == 0) {
            held = current;
            printf("HELD %d %d %d\n", held.slot, held.generation, held.ticket);
        } else {
            if (gap <= 2) {
                if (gap == 2) pause_ms(3);
                ns done = now();
                require(done >= c.sent, "clock moved backwards");
                observed[gap-1] = done - c.sent;
            }
            printf("I %d %d %d %d ", c.serial, current.slot, current.generation, current.ticket);
            decisions(held, c.active);
            putchar(' ');
            decisions(current, c.active);
            putchar('\n');
        }
        reply((Ack){gap > 0, gap == LAST});
    }
}

/* A lost application release is represented by a zero bit in a delivered
 * reply. Dropping a synchronous kernel reply would hang the protocol.
 * Four messages per case: retain R41, offer R43, report whether another
 * reservation is possible, then report a retry after the final both-clear. */
static void allocation(enum owner mode) {
    unsigned busy = 0;
    int first = reserve(&busy);
    Ack held = publish((Command){now(),41,0,{0,1,first}});
    if (held.release || mode == EARLY) checked(&busy,first);

    int second = reserve(&busy);
    require(second >= 0, "second reservation");
    Ack ack = publish((Command){now(),43,0,{0,2,second}});
    if ((ack.release && mode != IGNORE_RELEASE) || mode == ASSUME_RELEASE)
        checked(&busy,second);
    unsigned probe = busy;
    int possible = reserve(&probe);
    Ack done = publish((Command){now(),45,possible,{0,2,second}});
    require(done.held && done.release, "final acknowledgement");
    for (int i = 0; i < 2; ++i) if (busy & (1u<<i)) checked(&busy,i);
    int retry = reserve(&busy);
    require(retry >= 0, "retry reservation");
    Ack last = publish((Command){now(),47,0,{0,4,retry}});
    require(last.release, "retry acknowledgement");
    checked(&busy,retry);
    require(busy == 0, "ticket leak");
}

static Token input(pid_t sender, int serial, int *status) {
    Command c;
    Token t = observe(&c, sender);
    require(c.serial == serial && t.slot == 0 && t.generation == c.active.generation &&
            t.ticket == c.active.ticket, "ownership wire");
    *status = c.pressure;
    return t;
}

static void ownership(pid_t sender, int mode, int lost) {
    int ignored, possible;
    Token first = input(sender,41,&ignored);
    reply((Ack){0,0});
    Token second = input(sender,43,&ignored);
    reply((Ack){!lost,0});
    (void)input(sender,45,&possible);
    reply((Ack){1,1});
    Token retry = input(sender,47,&ignored);
    reply((Ack){1,0});
    printf("O %d %d %d %d %d %d %d\n",mode,lost,first.ticket,second.ticket,
        leased(first,second),possible,retry.ticket);
}

static void budget(const char *kind, ns elapsed) {
    const ns limit = 1000000ULL;
    printf("T %s %llu %d %d %d\n",kind,elapsed,
        elapsed <= limit,elapsed < limit,elapsed / 1000 <= limit / 1000);
}

int main(int argc,char **argv) {
    require(argc == 2 && strlen(argv[1]) == 32 &&
            strspn(argv[1],"0123456789abcdef") == 32, "run ID");
    alarm(80);
    setup();
    pid_t parent = getpid(), sender = fork();
    require(sender >= 0, "fork");
    if (!sender) {
        alarm(75);
        connect_sender(parent);
        send_series(LAST);
        for (int mode = 0; mode < OWNERS; ++mode)
            for (int lost = 0; lost < 2; ++lost) allocation((enum owner)mode);
        close_sender();
        _exit(0);
    }
#ifdef __QNXNTO__
    struct utsname u;
    require(!uname(&u),"uname");
    printf("PULSE-MUTATIONS 1 %s %s x86_64 %u ",u.sysname,u.release,
        (unsigned)_syspage_ptr->num_cpu);
#else
    close(cmd[1]);close(resp[0]);
    printf("PULSE-MUTATIONS 1 HOST - - 0 ");
#endif
    printf("%s %s %ld %ld\n",HUB_SOURCE,argv[1],(long)parent,(long)sender);
    identity(sender);
    for (int mode = 0; mode < OWNERS; ++mode)
        for (int lost = 0; lost < 2; ++lost) ownership(sender,mode,lost);
    budget("immediate",observed[0]);
    budget("held-3ms",observed[1]);
    budget("below",999999);
    budget("equal",1000000);
    budget("over",1000001);
    budget("last-ns",1000999);
    budget("next-us",1001000);
    int status;
    require(waitpid(sender,&status,0) == sender && WIFEXITED(status) &&
            !WEXITSTATUS(status), "sender exit");
    finish();
    puts("END");
    return fflush(stdout)==EOF?2:0;
}
