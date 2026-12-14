// QNX Hub | Priority replay | Node 22+ | zero packages

import {readFileSync,statSync} from "node:fs";

const C_SOURCE=String.raw`/* QNX Hub priority replay, format HUBP1. C11. No patient or device data.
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
`;

function pulseLab(){
  'use strict';
  const check = (ok,msg)=>{if(!ok)throw Error(msg)};
  function config(priorities='12222',depth=2,pool=4){
    check(typeof priorities==='string' && /^[12]{1,32}$/.test(priorities),'Expected 1 to 32 priorities (1 or 2)');
    check(Number.isInteger(depth)&&depth>=1&&depth<=32&&Number.isInteger(pool)&&pool>=1&&pool<=64,'Invalid depth or tag count');
    return {priorities,depth,pool,n:priorities.length};
  }
  const start=()=>({i:0,open:false,a:-1,b:-1,x:null,q:[]});
  function choices(s,c){
    const out=[];
    if(s.open) out.push('C');
    else if(s.i<c.n && s.q.length<c.depth) out.push('O');
    if(s.x) out.push('K');
    else if(s.q.length) out.push('D');
    return out;
  }
  function move(s,e,c){
    const t={...s,q:s.q.slice()};
    if(e==='O'){
      const id=++t.i,raw=(id-1)%c.pool;
      const live=new Set(t.q.map(v=>v.tag));
      if(t.x) live.add(t.x.tag);
      let tag=raw;
      if(live.size>=c.pool) tag=-1;
      else while(live.has(tag)) tag=(tag+1)%c.pool;
      const waiting=new Set(t.q.map(v=>v.early));
      let early=raw;
      if(waiting.size>=c.pool) early=-1;
      else while(waiting.has(early))early=(early+1)%c.pool;
      const item={id,p:+c.priorities[id-1],tag,early,raw};
      const pos=t.q.findIndex(v=>v.p<item.p);
      t.q.splice(pos<0?t.q.length:pos,0,item);
      t.a=tag;t.b=early;t.open=true;
    }else if(e==='C'){t.open=false}
    else if(e==='D'){t.x=t.q.shift()}
    else if(e==='K'){t.x=null}
    else throw Error('Unknown action');
    return t;
  }
  function verdict(s,c){
    const {i,open,x,a,q}=s;
    const raw=open && x.raw===(i-1)%c.pool;
    const reserved=open && a===x.tag && a>=0;
    const early=open && s.b===x.early && x.early>=0;
    const fifo=raw && q.length===0;
    const expected=open && i===x.id;
    return {expected,raw,reserved,early,fifo,pending:open};
  }
  function replay(c,word,complete=true){
    let s=start();const rows=[];
    for(const e of word){
      check(choices(s,c).includes(e),'Illegal event at '+(rows.length+1));
      const t=move(s,e,c);
      const item=e==='O'?t.q.find(v=>v.id===t.i):e==='D'?t.x:e==='K'?s.x:null;
      rows.push({step:rows.length+1,e,s:t,item,id:item?.id??s.i,result:e==='K'?verdict(s,c):null});
      s=t;
    }
    if(complete) check(word.length===4*c.n,'Incomplete order');
    return rows;
  }
  function solve(c){
    const rules=['pending','raw','fifo','early','reserved'];
    const totals={paths:0n,need:0n};
    for(const r of rules)totals[r]={bad:0n,extra:0n,miss:0n,first:''};
    totals.unsupported=0n;
    const memo=new Map();
    function visit(s){
      const key=JSON.stringify(s);
      if(memo.has(key))return memo.get(key);
      const options=choices(s,c);
      if(!options.length) return {...totals,paths:1n,tail:''};
      const t={paths:0n,need:0n,unsupported:0n};
      for(const r of rules)t[r]={bad:0n,extra:0n,miss:0n,first:''};
      for(const e of options){
        const v=e==='K'?verdict(s,c):null;
        const next=move(s,e,c),child=visit(next);
        const noTag=e==='O'&&next.a<0;
        t.paths+=child.paths;
        t.need+=child.need+(v?.expected?child.paths:0n);
        t.unsupported+=noTag?child.paths:child.unsupported;
        t.tail??=e+child.tail;
        for(const r of rules){
          const err=v&&v.expected!==v[r];
          const a=t[r], b=child[r];
          a.bad+=err?child.paths:b.bad;
          a.extra+=b.extra+(err&&v[r]?child.paths:0n);
          a.miss+=b.miss+(err&&!v[r]?child.paths:0n);
          if(!a.first&&(err||b.first))a.first=e+(err?child.tail:b.first);
        }
      }
      memo.set(key,t);return t;
    }
    const result=visit(start());
    if(result.unsupported)result.reserved=null;
    if(Math.min(c.depth,c.n)>c.pool)result.early=null;
    return {...result,states:memo.size};
  }
  return {config,replay,solve,choices,move,start,verdict};
}

function enumerateFive(prio){
  // Generate legal words without using the search engine. Derive valid alerts from positions.
  const n=prio.length, length=n*4;
  const ops=[],begins=[],ends=[],takes=[],tests=[];
  let paths=0,need=0,paired='',reordered='';
  const digest=[2166136261,2166136261,2166136261];
  const bad=[0,0,0],extra=[0,0,0],miss=[0,0,0];
  function score(){
    paths++;
    const pending=[],deliveries=[];
    let next=0;
    for(let t=0;t<length;t++){
      if(ops[t]==='O')pending.push(next++);
      if(ops[t]==='D'){
        let pick=pending.findIndex(id=>prio[id]==='2');
        const id=pending.splice(pick<0?0:pick,1)[0];
        deliveries.push(id);
      }
    }
    const d=[],k=[];
    deliveries.forEach((id,j)=>{d[id]=takes[j];k[id]=tests[j]});
    const tags=[[],[],[]];
    for(let i=0;i<n;i++){
      tags[0][i]=i%4;
      for(const rule of [1,2]){
        let occupied=0;
        for(let j=0;j<i;j++)if((rule===1?d:k)[j]>begins[i])occupied|=1<<tags[rule][j];
        let candidate=i%4;
        while(occupied&(1<<candidate)) candidate=(candidate+1)%4;
        tags[rule][i]=candidate;
      }
    }
    const failed=[0,0,0];
    for(let i=0;i<n;i++){
      const expected=k[i]<ends[i]; if(expected)need++;
      const active=ends.findIndex((end,index)=>begins[index]<k[i] && end>k[i]);
      tags.forEach((ids,r)=>{
        const signal=active>=0 && ids[active]===ids[i];
        if(signal!==expected){
          failed[r]=1;
          if(signal)extra[r]++;else miss[r]++;
        }
      });
    }
    let issued=0;
    for(const id of deliveries){
      while(issued<n && begins[issued]<k[id])issued++;
      const open=k[id]<ends[issued-1];
      const want=k[id]<ends[id];
      for(let r=0;r<3;r++){
        const tag=tags[r][id],active=tags[r][issued-1];
        const actual=open && tag===active;
        const code=((id+1)<<12)|(issued<<9)|(+open<<8)|(tag<<6)|(active<<4)|(+want<<1)|+actual;
        digest[r]=Math.imul(digest[r]^code,16777619)>>>0;
      }
    }
    for(let j=0;j<3;j++)bad[j]+=failed[j];
    if(failed[1] && !failed[2] && k[0]<k[4] && k[4]<ends[4] && ends[3]<d[0] && d[0]<begins[4] && !paired)paired=ops.join('');
    if(failed[0] && !failed[1] && k[4]<k[0] && k[0]<ends[4]&&!reordered)reordered=ops.join('');
  }
  function generate(a,b){
    const t=a+b;
    if(t===length){score();return}
    if(a<2*n && (a%2===1 || Math.ceil(a/2)-Math.ceil(b/2)<2)){
      ops[t]=a%2===0?'O':'C';
      (a%2===0?begins:ends)[a>>1]=t;
      generate(a+1,b);
    }
    if(b<2*n && (b%2===1 || b/2<Math.ceil(a/2))){
      ops[t]=b%2===0?'D':'K';
      (b%2===0?takes:tests)[b>>1]=t;
      generate(a,b+1);
    }
  }
  generate(0,0);
  return {paths,need,bad,extra,miss,paired,reordered,digest};
}

function explore(rule,depth=2,pool=4,levels=2){
  // Symmetry reduction. Only the residue of the next request and whether each
  // outstanding pulse belongs to the current request affect future decisions.
  if(!['raw','early','reserved'].includes(rule)||![1,2,3].includes(depth)||![2,3,4,5,8].includes(pool)||![1,2].includes(levels))throw Error('Bounds');
  const seen=new Set(), work=[];
  let edges=0, flaws=0, blocked=0, witness=null, firstBlocked=null, valid=0;
  const sig=s=>JSON.stringify([s.next,s.active,s.q,s.held]);
  function put(t,word,p){
    const key=sig(t);
    if(!seen.has(key)){work.push([t,word,p]);seen.add(key)}
  }
  put({next:0,active:-1,q:[],held:null},'','');
  for(let i=0;i<work.length;i++){
    const [s,w,p]=work[i];
    if(s.active<0 && s.q.length<depth){
      const taken=rule==='raw'?[]:s.q.map(x=>x[1]);
      if(rule==='reserved' && s.held)taken.push(s.held[1]);
      let tag=s.next;
      while(taken.includes(tag)&&tag!==-1){
        tag=(tag+1)%pool;
        if(tag===s.next)tag=-1;
      }
      if(tag<0){blocked++;firstBlocked??={w,p}}
      else for(let u=1;u<=levels;u++){
        const q=s.q.concat([[u,tag,1]]).sort((a,b)=>b[0]-a[0]);
        put({...s,q,active:tag,next:(s.next+1)%pool},w+'O',p+u);
        edges++;
      }
    }
    if(s.active>=0){
      const stale=x=>[x[0],x[1],0];
      put({...s,active:-1,held:s.held&&stale(s.held),q:s.q.map(stale)},w+'C',p);
      edges++;
    }
    if(s.held){
      const wanted=!!s.held[2],got=s.active===s.held[1];
      if(wanted)valid++;
      if(wanted!==got){flaws++;witness??={w:w+'K',p,wanted,got}}
      put({...s,held:null},w+'K',p);edges++;
    }else if(s.q.length){
      put({...s,held:s.q[0],q:s.q.slice(1)},w+'D',p);edges++;
    }
  }
  return {states:seen.size,edges,flaws,blocked,witness,firstBlocked,valid};
}

function matchLog(lab,source,which){
  const c=lab.config('11',2,2), seen=new Set();
  const rows=source.trimEnd().split(/\r?\n/);
  if(which!=='host'){
    if(rows.shift()!=='SYSTEM QNX 8.0.0 x86pc'||!/^ELF [a-f0-9]{64}$/.test(rows.shift()))throw Error('Capture header');
  }
  if(rows.shift()!==(which==='host'?'RACE1 HOST 0 0 0 0':'RACE1 QNX '+which+' 1 2 3'))throw Error('Header');
  let required=0,extra=0;
  for(let order=1;order<=22;order++){
    const [mark,index,seq]=rows.shift().split(' ');
    if(mark!=='ORDER'||+index!==order||seen.has(seq)||seq.replace(/[DKNT]/g,'')!=='COF'||seq.replace(/[COF]/g,'')!=='DKNT')throw Error('Order');
    seen.add(seq);
    const trace=lab.replay(c,'O'+seq.replace('F','C').replace('N','D').replace('T','K')).slice(1);
    for(const [j,t] of trace.entries()){
      const [kind,op,active,pending,pulse,state,equal,both,want,actual]=rows.shift().split(' ');
      if(kind!=='STEP'||seq[j]!==op||+active!==40+t.s.i||+pending!==+t.s.open)throw Error('Wrong state');
      if(t.result){
        const {expected,raw}=t.result;
        if(+pulse!==40+t.id||+want!==+expected||+state!==+t.s.open||+equal!==+(t.s.i===t.id)||+both!==+raw||+actual!==+raw)throw Error('Decision '+order+'.'+(j+1));
        if(expected)required++;
        if(+state&&!expected)extra++;
      }
    }
  }
  if(rows.length!==1||rows[0]!=='RESULT 22 0')throw Error('Summary');
  return {which,orders:seen.size,checks:2*seen.size,required,extraPending:extra};
}

function pulseReport(engine){
  const samples=[
    ['11111','OCOCDOCKDOCKDOKDKDKC',15,'Equal priority'],
    ['12211','OCOCDOCKDOCKDOKDKDKC',15,'Shortest failure'],
    ['12222','OCOCDOCKDOCKDKDOKDKC',17,'Held past receipt'],
    ['12222','OCOCDOCKDOCKDOKDKDKC',19,'Still queued']
  ];
  const policies=[
    ['cycle','raw','raw',s=>(s.i-1)%4,'Cycle through four tags'],
    ['receive','early','early',s=>s.b,'Release at receipt'],
    ['check','reserved','tag',s=>s.a,'Release after checking']
  ];
  function quick(){
    const rows=[];
    for(const [j,[p,w]] of samples.entries()){
      const trace=engine.replay(engine.config(p),w);
      for(const [name,key,field,current] of policies){
        rows.push(['CASE',j+1,p,name].join(' '));
        for(const t of trace)if(t.result)rows.push(
          ['K',p,name,t.step,t.id,t.s.i,+t.s.open,t.item[field],current(t.s),+t.result.expected,+t.result[key]].join(' ')
        );
      }
    }
    return rows;
  }
  function full(matrix){
    return matrix.flatMap(r=>policies.map(([name],j)=>
      ['P',r.prio,name,r.paths,r.need,r.extra[j],r.miss[j],r.digest[j]].join(' ')));
  }
  function verify(raw,matrix){
    if(typeof raw!=='string'||raw.length>32768)throw Error('Use a plain text report up to 32 KiB');
    const rows=raw.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
    const header=rows.shift().match(/^HUBP1 (QUICK|ALL) (HOST|QNX [0-9]+(?:\.[0-9]+){1,3} (?:x86_64|aarch64|other))$/);
    if(!header)throw Error('Expected a HUBP1 report with mode and target on line 1');
    const sweep=header[1]==='ALL';
    const want=quick().concat(sweep?full(matrix):[],['END']);
    for(let i=0;i<Math.max(want.length,rows.length);i++)if(rows[i]!==want[i]){
      const hint=want[i]?.startsWith('P ')?'Priority profile':want[i]?.startsWith('K ')?'Pulse check':'Record';
      throw Error(hint+' differs at line '+(i+2)+'. Expected '+(want[i]??'end of file')+'. Found '+(rows[i]?.slice(0,90)??'end of file')+'.');
    }
    return {reported:header[2],mode:header[1],checks:60,summaries:sweep?96:0};
  }
  return {samples,policies,quick,full,verify};
}

function testLab(lab,report,enumerate,search){
  const assert=(x,label)=>{if(!x)throw Error(label)};
  const two=lab.solve(lab.config('11',2,2)),three=lab.solve(lab.config('111',3,2));
  assert(two.paths===22n && two.pending.bad===9n && two.need===9n && two.raw.bad===0n,'Two-request control');
  assert(three.paths===211n && three.raw.bad===25n,'Three requests and two tags');
  const matrix=[],totals=[0,0,0,0,0],affected=[];
  for(let m=0;m<32;m++){
    const prio=m.toString(2).padStart(5,'0').replaceAll('1','2').replaceAll('0','1');
    const a=enumerate(prio),b=lab.solve(lab.config(prio));
    assert(a.paths===20016 && BigInt(a.paths)===b.paths && BigInt(a.need)===b.need && b.unsupported===0n,prio+' coverage');
    for(const [j,[,key]] of report.policies.entries()){
      for(const v of ['bad','extra','miss'])assert(BigInt(a[v][j])===b[key][v],prio+' '+key+' '+v);
      assert(a.miss[j]===0 && a.extra[j]===a.bad[j],prio+' missed alert or two extras');
      totals[j+2]+=a.bad[j];
    }
    totals[0]+=a.paths;totals[1]+=a.need;
    if(a.bad[0])affected.push(prio);
    matrix.push({prio,...a});
  }
  assert(totals.join(',')==='640512,449432,2584,1908,0','Totals');
  assert(affected.join(',')==='12211,12212,12221,12222','Affected priority assignments');
  const graph=search('reserved'),raw=search('raw'),early=search('early');
  assert(graph.flaws===0 && graph.blocked===0 && graph.states===936 && graph.edges===1732 && graph.valid>0,'Reachability');
  assert(raw.witness.w.length===15 && early.witness.w.length===15 && raw.witness.p==='12211','Shortest prefix');
  assert(search('raw',2,4,1).flaws===0 && search('raw',2,8).witness.w.length===31,'Priority and width controls');
  assert(search('reserved',2,2).blocked>0 && search('reserved',2,3).blocked===0,'Insufficient tag control');
  const wide=lab.solve(lab.config('122222222',2,8));
  assert(wide.paths===200000256n && wide.raw.bad===764847n && wide.reserved.bad===0n,'Eight-tag wrap');
  for(const [idx,[p,w]] of report.samples.entries()){
    const trace=lab.replay(lab.config(p),w);
    assert(trace.filter(t=>t.result?.expected).length===1,'Required alert');
    const errors=report.policies.map(([,key])=>trace.filter(t=>t.result && t.result.expected!==t.result[key]).length);
    assert(errors.join('')===['000','110','110','100'][idx],'Witness '+idx);
  }
  let rejected=0;
  function reject(f){try{f()}catch{rejected++;return}throw Error('Negative control accepted')}
  reject(()=>lab.replay(lab.config(),'OCOCO'));
  reject(()=>lab.replay(lab.config(),'ODKD'));
  reject(()=>lab.replay(lab.config(),'ODK'));
  for(const all of [false,true]){
    const lines=['HUBP1 '+(all?'ALL':'QUICK')+' HOST',...report.quick(),...(all?report.full(matrix):[]),'END'];
    const source=lines.join('\n')+'\n';
    report.verify(source,matrix);
    report.verify(source.replaceAll('\n','\r\n'),matrix);
    reject(()=>report.verify(source+'END\n',matrix));
    reject(()=>report.verify(source.replace('HOST','QNX'),matrix));
    reject(()=>report.verify(source.replace('CASE 1','CASE 3'),matrix));
    reject(()=>report.verify(source.replace(/\nK .+?\n/,'\n'),matrix));
    reject(()=>report.verify(source.replace('END\n',''),matrix));
    for(let i=1;i<lines.length-1;i++){
      const copy=lines.slice();
      copy[i]=copy[i].slice(0,-1)+(copy[i].endsWith('1')?'0':'1');
      reject(()=>report.verify(copy.join('\n'),matrix));
    }
  }
  return {totals,affected,matrix,graph,shortest:raw.witness,rejected};
}

function readSmall(path){ const info=statSync(path); if(!info.isFile()||info.size>32768)throw Error("Expected a regular file up to 32 KiB"); return readFileSync(path,"utf8"); }

// Audit a normalized application trace, never a device protocol. Pure text only.
function auditTrace(text, engine) {
  if (typeof text !== 'string' || text.length > 8192) throw Error('Choose an event log up to 8 KiB.');
  const lines = text.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
  if(!lines.length || lines.length>128) throw Error('Use 1 to 32 complete requests.');
  const tags=[], observed=[], ids=[];
  let p='', word='';
  for(const [k,line] of lines.entries()){
    const m=/^(OPEN|CLOSE|TAKE|CHECK) ([1-9][0-9]?)(?: ([0-3]))?(?: ([0-3]))?$/.exec(line);
    const bad=()=>{throw Error('Invalid event at line '+(k+1)+'. Compare the example format.')};
    if(!m)bad();
    const [,cmd,id,a,b]=m;
    if(cmd==='OPEN'){
      if(+id!==tags.length+1 || !['1','2'].includes(a) || b===undefined)bad();
      p+=a;tags.push(+b);
    }else if(cmd==='CHECK'){
      if(!['0','1'].includes(a) || b!==undefined)bad();
    }else if(a!==undefined)bad();
    observed.push(cmd==='CHECK'?+a:null); ids.push(+id);
    word+=({OPEN:'O',CLOSE:'C',TAKE:'D',CHECK:'K'})[cmd];
  }
  if(!p.length || word.length!==4*p.length)throw Error('Each request needs one open, close, take and check.');
  const rows=engine.replay(engine.config(p),word);
  const checks=[];
  for(const [k,t] of rows.entries()){
    if(t.id!==ids[k])throw Error('Order differs at line '+(k+1)+'. Expected R'+t.id+' in this queue model.');
    if(!t.result)continue;
    const expected=+t.result.expected;
    checks.push({step:t.step,from:t.id,active:t.s.open?t.s.i:null,tag:tags[t.id-1],
      current:t.s.open?tags[t.s.i-1]:null,expected,observed:observed[k],modeled:+t.result.reserved});
  }
  return {p,word,checks,wrong:checks.filter(v=>v.observed!==v.expected).length,
    missed:checks.filter(v=>v.expected&&!v.observed).length,
    replayWrong:checks.filter(v=>v.modeled!==v.expected).length};
}
function exampleTrace(engine,report) {
  const [p,word]=report.samples[1];
  return engine.replay(engine.config(p),word).map(t=>{
    const cmd=({O:'OPEN',C:'CLOSE',D:'TAKE',K:'CHECK'})[t.e];
    return cmd+' '+t.id+(t.e==='O'?' '+t.item.p+' '+t.item.raw:t.e==='K'?' '+Number(t.result.raw):'');
  }).join('\n')+'\n';
}

// Standalone runner. The build embeds the original priority engine, model and trace reader above.
import {writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const baseline = [
  '/* Choose a tag for the next request. Bit n is set while tag n is reserved.',
  ' * Inputs are preferred 0..3, busy 0..15. At least one tag is free.',
  ' * Replace the function body with your own pure, deterministic policy. */',
  'static int choose_tag(int preferred, unsigned busy) {',
  '    for (int i = 0; i < 4; ++i) {',
  '        int tag = (preferred + i) % 4;',
  '        if (!(busy & (1u << tag))) return tag;',
  '    }',
  '    return -1;',
  '}',''
].join('\n');
const broken = 'static int choose_tag(int preferred, unsigned busy) { (void)busy; return preferred; }';
const engine=pulseLab(),report=pulseReport(engine);
function verifyFile(raw) {
  const {matrix}=testLab(engine,report,enumerateFive,explore);
  const v=report.verify(raw,matrix);
  if(v.reported!=="HOST"&&!v.reported.startsWith("QNX 8."))throw Error("Expected QNX 8 or HOST.");
  if(v.mode!=='ALL') throw Error('This kit requires the full --all run.');
  console.log('PASS    '+v.checks+' checks and '+v.summaries+' summaries match the model');
  console.log('Origin  '+v.reported+' (self-reported in the transcript)');
}
function candidateSource(header) {
  // Reject out-of-range tags before shifting. Decisions are judged by full identity,
  // so a different valid tag selection can still pass. Keep the control arms intact.
  return C_SOURCE.replace('static void run(',header+'\nstatic void run(')
    .replace('active = allocate_tag(issued % 4, busy);',[
      'active = rule == POLICY_CHECK ? choose_tag(issued % 4, busy) : allocate_tag(issued % 4, busy);',
      '            if (active < 0 || active > 3) fail("tag outside 0..3");'
    ].join('\n'))
    .replace('if (trace)',[
      'if (rule == POLICY_CHECK && want != alert) {',
      '                fprintf(stderr,"FAIL    Step %d | pulse R%d | active R%d | tag %d | expected %d | got %d\\n",',
      '                        j+1,held.id,issued,held.tag,want,alert);',
      '                fprintf(stderr,"Replay  %s   %.20s\\n",pri,word);',
      '                exit(3);',
      '            }',
      '            if (trace)'
    ].join('\n'));
}
function host(header) {
  const d=mkdtempSync(join(tmpdir(),'pulse-hub-'));
  try{
    const file=join(d,'priority.c'),bin=join(d,'priority');
    writeFileSync(file,header===null?C_SOURCE:candidateSource(header));
    execFileSync(process.env.CC||'cc',['-std=c11','-O2','-Wall','-Wextra','-Werror',file,'-o',bin],{timeout:30000});
    const r=spawnSync(bin,['--all'],{encoding:'utf8',timeout:45000});
    if(r.error)throw r.error;
    if(r.status!==0){process.stderr.write(r.stderr||'Regression failed.\n');process.exitCode=r.status||1;return}
    if(header!==null){
      const summaries=r.stdout.split('\n').filter(x=>/^P [12]{5} check /.test(x));
      let paths=0,kept=0;
      for(const s of summaries){
        const [, , ,n,need,falseCount,missed]=s.split(' ');
        if(+falseCount||+missed)throw Error('Wrong decision in '+s);
        paths+=+n;kept+=+need;
      }
      if(summaries.length!==32 || paths!==640512 || kept!==449432 || !r.stdout.endsWith('END\n'))throw Error('Incomplete suite.');
      console.log('PASS    Candidate C policy | 640,512 cases | 0 false alerts | 449,432 required alerts kept');
      return;
    }
    verifyFile(r.stdout);
    writeFileSync('return.txt',r.stdout,{flag:'wx'});
    console.log('Saved   return.txt  '+createHash('sha256').update(r.stdout).digest('hex').slice(0,16));
  }finally{rmSync(d,{recursive:true,force:true})}
}
function main(args) {
  if(!args.length)return host(null);
  const [cmd,file]=args;
  if(cmd==='--demo-bug'&&args.length===1)return host(broken);
  if(cmd==='--init'&&args.length===1){
    writeFileSync('policy.h',baseline,{flag:'wx'});console.log('Created policy.h. Run node pulse-kit.mjs --test policy.h');return;
  }
  if(cmd==='--test'&&args.length===2)return host(readSmall(file));
  if(cmd==='--emit'&&args.length===1){process.stdout.write(C_SOURCE);return}
  if(cmd==='--verify'&&args.length===2)return verifyFile(readSmall(file));
  if(cmd==='--example'&&args.length===1){process.stdout.write(exampleTrace(engine,report));return}
  if(cmd==='--audit'&&args.length===2){
    const a=auditTrace(readSmall(file),engine);
    console.log(JSON.stringify(a,null,2));if(a.wrong)process.exitCode=3;return
  }
  throw Error('Run without options for the host check, or use --init | --test policy.h | --demo-bug | --emit | --verify return.txt | --example | --audit events.txt');
}
try{main(process.argv.slice(2))}catch(e){
  console.error(e.code==='EEXIST'?'Keep your existing '+e.path+' and run in a fresh directory.':e.message);
  process.exitCode=1;
}
