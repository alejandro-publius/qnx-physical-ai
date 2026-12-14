/* Independent state machine. Enumerate enabled actions without using C's
   sender and observer indices. 41, 42 and 43 are oracle identities. */
(() => {
  function enabled(s, n) {
    let a = [];
    if (s.open) a.push('C');
    else if (s.id < 40 + n) a.push('O');
    if (s.hand) a.push('K');
    else if (s.queue.length) a.push('D');
    return a;
  }
  function advance(prev, event) {
    const s = {...prev, queue:prev.queue.slice(), event, step:prev.step+1, check:null};
    if (event === 'O') {
      s.id++; s.open=true;
      s.queue.push(s.id);
    }
    if (event === 'C') s.open=false;
    if (event === 'D') s.hand=s.queue.shift();
    if (event === 'K') {
      const expected=+(s.open && s.hand===s.id);
      const old=+(s.open && slot(s.id)===slot(s.hand));
      const fix=+(old && gen(s.id)===gen(s.hand));
      s.check={expected,old,fix,from:s.hand};
      s.hand=null;
    }
    s.subject=s.check?.from || (event==='D' ? s.hand : s.id);
    return s;
  }
  const slot=id=>(id-41)%2, gen=id=>1+Math.floor((id-41)/2);
  function suite(n) {
    const orders=[];
    function walk(s,word,steps) {
      const opts=enabled(s,n);
      if (!opts.length) {
        if (steps.length!==4*n) throw Error('Incomplete path');
        orders.push({number:orders.length+1,word,steps,checks:steps.filter(t=>t.check)});
      }
      for(const event of opts){
        const next=advance(s,event);
        walk(next,word+event,[...steps,next]);
      }
    }
    walk({id:40,open:false,queue:[],hand:null,step:0},'',[]);
    let rows=[], bad=0, repaired=0, required=0, kept=0;
    for (const o of orders) {
      rows.push('ORDER '+n+' '+o.number+' '+o.word);
      o.fail=o.checks.some(t=>t.check.old!==t.check.expected);
      bad+=+o.fail;
      repaired+=+o.checks.some(t=>t.check.fix!==t.check.expected);
      for (const s of o.checks) {
        const {from,expected,old,fix}=s.check;
        required+=expected; kept+=fix*expected;
        s.record=['K',s.step,from,s.id,+s.open,slot(from),gen(from),slot(s.id),gen(s.id),expected,old,fix].join(' ');
        rows.push(s.record);
      }
    }
    rows.push(['SUMMARY',n,orders.length,bad,repaired,required,kept].join(' '));
    return {orders,bad,repaired,required,kept,rows};
  }
  const two=suite(2), three=suite(3), body=[...two.rows,...three.rows,'END'];
  function verify(text,source,mode='QNX',nonce,arch){
    if(typeof text!=='string'||text.length>40000) throw Error('Expected one short text transcript.');
    const lines=text.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
    const head=lines.shift().split(' ');
    const [v,kind,cpu,release,machine,hash,run]=head;
    if (v!=='HUB2'||head.length!==7||kind!==mode) throw Error('Expected a HUB2 '+mode+' transcript.');
    if(!['x86_64','aarch64'].includes(cpu)||(arch&&cpu!==arch)) throw Error('CPU mismatch.');
    if(kind==='QNX' && (!/^8\.0(?:\.[\w.-]+)?$/.test(release)||!/^[\w.-]{1,64}$/.test(machine)||
       !/^[a-f0-9]{32}$/.test(run))) throw Error('Invalid QNX 8.0 metadata or run identifier.');
    if(kind==='HOST' && (release!=='-'||machine!=='-'||run!=='manual')) throw Error('Invalid host metadata.');
    if(hash!==source||!/^[a-f0-9]{64}$/.test(source)) throw Error('Source hash differs. Use the matching C file.');
    if(nonce && run!==nonce) throw Error('Wrong run identifier.');
    if(lines.length!==body.length) throw Error('Unexpected transcript length.');
    const i=body.findIndex((row,i)=>row!==lines[i]);
    if(i!==-1) throw Error('Decision or order differs at line '+(i+2)+'.');
    return {kind,cpu,release,machine,run,orders:233,decisions:677};
  }
  globalThis.Hub={two,three,slot,gen,verify,body};
})();
