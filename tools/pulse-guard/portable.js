// Shared by the offline reviewer and the CLI. The generated C test runs on
// recorded inputs. Only check.mjs --guard compiles the rule into a live probe.
(() => {
  const requireInput = (ok,why) => {if (!ok) throw Error(why)};
  const limit = 32768;
  function header(boots) {
    requireInput(boots.length===2 && boots.every(b=>/^[a-f0-9]{64}$/.test(b.pin) &&
      b.rows.length===PulseSweep.last), 'Expected both extended recordings.');
    return 'HUB-GUARD 1 '+boots.map(b=>b.pin).join(' ');
  }
  function program(boots,key) {
    const stamp = header(boots);
    const rule = {
      8:'((event.generation ^ active.generation) & 255) == 0',
      9:'((event.generation ^ active.generation) & 511) == 0',
      lease:'event.ticket == active.ticket'
    };
    requireInput(PulseSweep.rules.includes(key),'Choose a built-in guard.');
    const tokens = boots[0].rows.map((r,i)=>{
      const fields = [r.slot,r.gen,r.ticket];
      requireInput(r.raw===boots[1].rows[i].raw && fields.every(Number.isSafeInteger), 'Input mismatch.');
      return '    {'+fields.join(', ')+'}, /* R'+(41+r.gap)+' */';
    });
    return `/* QNX Hub | 1,026 token pairs from two QNX 8.0.0 x86_64 recordings.
 * Edit only pulse_accept(). Return nonzero to accept an alert.
 * This tests a decision on your host, without IPC, timing or a live QNX guest.
 * The sender must reserve tickets until the observer acknowledges the alert.
 *
 * cc -std=c11 -Wall -Wextra -Werror pulse-guard.c -o pulse-guard
 * ./pulse-guard > pulse.txt
 * Open pulse.txt in QNX Hub under Test your C guard. Exit 1 means a wrong decision.
 */
#ifndef HUB_GUARD
#include <stdio.h>
typedef struct {int slot, generation, ticket;} Token;
#endif

static int pulse_accept(Token event, Token active) {
    return event.slot == active.slot && ${rule[key]};
}

#ifndef HUB_GUARD
/* Each row is slot, full generation, ticket. Both guests saw these inputs. */
static const Token inputs[] = {
${tokens.join('\n')}
};

int main(void) {
    const Token held = {0, 1, 0}; /* R41 */
    int failed = 0;
    puts("${stamp}");
    for (int i = 0; i < 1026; ++i) {
        Token current = inputs[i];
        int stale = !!pulse_accept(held, current);
        int kept = !!pulse_accept(current, current);
        printf("%d %d %d %d %d %d\\n", i+1, current.slot, current.generation,
               current.ticket, stale, kept);
        if (stale || !kept) failed = 1;
    }
    puts("END");
    return ferror(stdout) || fflush(stdout) == EOF ? 2 : failed;
}
#endif
`;
  }

  function inspect(boots,text) {
    requireInput(typeof text==='string' && text.length<=limit,'Choose pulse.txt up to 32 KiB.');
    const lines = text.replaceAll('\r\n','\n').split('\n');
    requireInput(lines.shift()===header(boots),'Choose the output of a C guard from these recordings.');
    requireInput(lines.pop()==='' && lines.pop()==='END' && lines.length===PulseSweep.last,
      'Expected 1,026 rows and a complete ending.');
    const rows = lines.map((line,i)=>{
      const r = boots[0].rows[i];
      const start = [i+1,r.slot,r.gen,r.ticket,''].join(' ');
      const result = line.slice(start.length);
      requireInput(r.raw===boots[1].rows[i].raw && line.startsWith(start) && /^[01] [01]$/.test(result),
        'Check the inputs and decisions for R'+(42+i)+'.');
      return {gap:i+1,slot:r.slot,gen:r.gen,ticket:r.ticket,stale:result[0]==='1',valid:result[2]==='1'};
    });
    const stale = rows.filter(r=>r.stale).length;
    const missed = rows.filter(r=>!r.valid).length;
    return {rows, stale, missed, passed:rows.length*2-stale-missed, failures:rows.filter(r=>r.stale || !r.valid)};
  }
  globalThis.PulseGuard = {program,inspect,limit};
})();
