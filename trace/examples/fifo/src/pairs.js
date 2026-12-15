// One parser for Node and the offline debugger. No transcript content is executed.
(() => {
  const gaps=[1,2,4,8,16,32,510,512];
  function need(ok,why) { if (!ok) throw Error(why); }
  const num=s=>typeof s==='string' && /^(0|[1-9][0-9]{0,14})$/.test(s);
  function parse(log,source,run,host=false) {
    need(typeof log==='string'&&log.length<12000,'Invalid bridge transcript size.');
    const lines=log.replaceAll('\r\n','\n').replace(/\n$/,'').split('\n');
    const [tag,kind,ver,machine,hash,id,p,q,...rest]=lines.shift().split(' ');
    need(tag==='BRIDGE'&&!rest.length&&[kind,ver,machine].join(' ')===(host?'HOST - -':'QNX 8.0.0 x86pc'),'Unexpected platform.');
    need(/^[a-f0-9]{64}$/.test(hash)&&hash===source && /^[a-f0-9]{32}$/.test(id)&&id===run,'Wrong source or run ID.');
    need(num(p)&&num(q)&&+p>0&&+q>0&&p!==q,'Expected two process IDs.');
    const rows=[];
    let last=0,count=0;
    for(const gap of gaps)for(const hold of [0,3]){
      const raw=lines.shift()||'', [name,...fields]=raw.split(' ');
      need(name==='PAIR'&&fields.length===16&&fields.every(num),'Malformed pair.');
      const [distance,delay,active,slot,gen,old,ticket,mask,stale,valid,pressure,s0,r0,s1,r1,check]=fields.map(Number);
      need(distance===gap && delay===hold && active===41+gap,'Missing or reordered pair.');
      // Derive collision widths by modular arithmetic, independent of the C bit mask.
      let collisions=0;
      for(let b=0;b<=9;b++) if(gap%(2**(b+1))===0) collisions+=2**b;
      need(slot===gap%2 && gen===1+Math.floor(gap/2) && mask===collisions,'Counter results differ.');
      need(old===0 && ticket===1-slot && pressure===1-slot && !stale && valid===1,'Ticket or alert invariant failed.');
      need(last<=s0 && s0<=r0 && r0<=s1 && s1<=r1 && r1<=check && check-r1>=delay*1000000,'Inconsistent monotonic samples.');
      last=check;count+=gap+1;
      rows.push({gap,delay,active,slot,gen,old,ticket,mask,stale,valid,pressure,s0,r0,s1,r1,check,raw});
    }
    need(lines.join('\n')==='RESULT '+rows.length+' '+count+'\nEND','Incomplete or repeated bridge run.');
    return {kind,source,run,observer:+p,sender:+q,rows,count};
  }
  const rules=['lease','quiet',...Array.from({length:10},(_,i)=>String(i))];
  function score(r,rule,us) {
    need(rules.includes(rule),'Choose a counter width from 0 to 9, lease or quiet.');
    need(us===null||(Number.isInteger(us)&&us>=1&&us<=1000000),'Limit must be 1 to 1000000 microseconds.');
    const stale=rule==='lease'?!!r.stale:rule==='quiet'?false:!!(r.mask & 2**Number(rule));
    const valid=rule==='quiet'?false:!!r.valid;
    const ns=r.check-r.s1, late=us!==null&&ns>us*1000;
    return {stale,valid,ns,late,pass:!stale&&valid&&!late};
  }
  function report(boots,rule,us) {
    const tests=[];
    for(const boot of boots)for(const r of boot.rows){
      const {stale,valid,late,ns}=score(r,rule,us);
      const suite='hub.pulse.x86_64.cpu'+boot.cpu;
      const test=(what,fail,reason)=>tests.push({suite,name:'R'+r.active+'.hold'+r.delay+'ms.'+what,fail,reason});
      test('stale',stale,'Accepted R41 as R'+r.active);
      test('current',!valid,'Missed R'+r.active);
      if(us!==null)test('budget',late,ns+' ns exceeds '+us*1000+' ns');
    }
    const failures=tests.filter(t=>t.fail);
    const xml=['<?xml version="1.0" encoding="UTF-8"?>',
      '<testsuite name="QNX-Hub" tests="'+tests.length+'" failures="'+failures.length+'">',
      ...tests.map(t=>'  <testcase classname="'+t.suite+'" name="'+t.name+'">'+(t.fail?'<failure message="'+t.reason+'"/>':'')+'</testcase>'),
      '</testsuite>',''].join('\n');
    return {tests,failures,xml,pass:!failures.length};
  }
  // Small self-contained host test for the exact two observations.
  function fixture(boot,r,rule) {
    score(r,rule,null);
    const body=rule==='lease'?'return event.slot == active.slot && event.ticket == active.ticket;':
      rule==='quiet'?'(void)event; (void)active; return 0;':
      'return event.slot == active.slot && ((event.gen ^ active.gen) & '+(2**Number(rule)-1)+'u) == 0;';
    return `/* QNX Hub | C11 host regression derived from two recorded observations.
 * Guest ${boot.run} / x86_64 / ${boot.cpu} vCPU / observer ${boot.observer}
 * Raw record: ${r.raw}
 * Receipt SHA-256: ${boot.pin}
 * Edit accept() to check your guard. The sender reserves each ticket until
 * acknowledgement. See bridge.c for allocation, exhaustion and release.
 * This fixture tests a predicate only. It sends no IPC and measures no time.
 * cc -std=c11 -Wall -Wextra -Werror pulse-case.c -o pulse-case && ./pulse-case
 */
#include <stdio.h>
typedef struct {unsigned slot,gen,ticket;} Token;
static int accept(Token event, Token active) {
    ${body}
}
int main(void) {
    const Token held={0,1,${r.old}}, active={${r.slot},${r.gen},${r.ticket}};
    int stale=!!accept(held,active), current=!!accept(active,active);
    printf("R41 stale %d (want 0), R${r.active} current %d (want 1)\\n",stale,current);
    return stale || !current;
}
`;
  }
  globalThis.Pairs={gaps,parse,score,report,fixture};
})();
(() => {
 const {score,report}=Pairs;
 function receipt(bridges,state) {
   const {cpu,gap,delay,rule,limit,timing}=state;
   if(typeof timing!=='boolean'||limit===null)throw Error('Invalid timing option.');
   const b=bridges.find(x=>x.cpu===cpu), r=b?.rows.find(x=>x.gap===gap&&x.delay===delay);
   if(!r)throw Error('Unknown case.');
   const result=score(r,rule,limit), gate=report(bridges,rule,timing?limit:null);
   return {schema:'qnx-hub/pulse-review/1',selection:{cpu,gap,delay,rule,limit,timing},
     receipts:bridges.map(x=>x.pin),raw:r.raw,result,checks:gate.tests.length,
     failures:gate.failures.map(f=>f.suite+'.'+f.name),pass:gate.pass};
 }
 function restore(bridges,text){
   if(typeof text!=='string'||text.length>16000)throw Error('Expected a small review.');
   const input=JSON.parse(text);
   const actual=receipt(bridges,input.selection);
   if(JSON.stringify(input)!==JSON.stringify(actual))throw Error('Review does not match these recordings.');
   return actual;
 }
 Object.assign(Pairs,{receipt,restore});
})();
