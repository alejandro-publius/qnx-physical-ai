/* Same offline verifier in the CLI and the replay. Inputs are data only. */
function hubReadHeader(raw){
  if(typeof raw!=='string'||raw.length>48000)throw Error('Invalid transcript size.');
  const line=raw.split('\n',1)[0];
  const m=/^HUBT1 (LINUX|QNX) ([\w.+-]{1,70}) (x86_64|aarch64) ([\w.-]{1,40}) ([1-9]\d{0,9}) (-1|\d{1,10}) ([0-9a-f]{32})$/.exec(line);
  if(!m)throw Error('Unrecognized transport header.');
  const [,os,release,cpu,machine,pid,scoid,nonce]=m;
  if(os==='QNX'?(!/^8\.0(?:\.[\w.-]+)?$/.test(release)||+scoid<0):scoid!=='-1')throw Error('Inconsistent transport metadata.');
  return {os,release,cpu,machine,pid:+pid,scoid:+scoid,nonce};
}
function hubKernelLine(line,h){
  const start=/^\s*t:0x([\da-fA-F]{8,16})\s+CPU:(\d+)\s+/.exec(line);
  if(!start)return null;
  const body=line.slice(start[0].length).trim();
  // QNX 8 traceprinter can print the marker text twice, first as a string,
  // then as six little-endian words. Validate both forms when present.
  const m=/^USREVENT\s*:\s*EVENT\s*:\s*12\s+STR\s*:\s*"HUB([a-f0-9]{16})_(\d{3})"(.*)$/.exec(body);
  if(m&&m[1]===h.nonce.slice(0,16)){
    if(m[3]){
      const bytes='HUB'+m[1]+'_'+m[2]+'\0';
      const fields=m[3].match(/^,\s*(.*)$/)?.[1].split(/\s+/);
      if(!fields||fields.length!==6)throw Error('Unexpected marker payload.');
      for(let n=0;n<6;n++){
        let word=0;
        for(let j=0;j<4;j++)word|=bytes.charCodeAt(n*4+j)<<(j*8);
        if(fields[n].toLowerCase()!=='d'+n+':0x'+(word>>>0).toString(16).padStart(8,'0'))
          throw Error('Marker text and bytes disagree at event '+m[2]+'.');
      }
    }
    return {op:'marker',serial:+m[2],cpu:+start[2]};
  }
  const v=/^COMM\s*:\s*(SND_PULSE|REC_PULSE)\s+scoid:(0x[\da-fA-F]+|\d+)\s+pid:(\d+)$/.exec(body);
  if(v&&Number(v[2])===h.scoid&&Number(v[3])===h.pid)
    return {op:v[1]==='SND_PULSE'?'O':'D',cpu:+start[2]};
  return null;
}
function hubExtract(decoded,h){
  const events=[];
  for(const [i,s] of decoded.split(/\r?\n/).entries()){
    if(hubKernelLine(s,h))events.push((i+1)+' '+s);
  }
  return events.join('\n');
}
function hubValidate(pack,sourceHash,engine,report){
  const need=(v,s)=>{if(!v)throw Error(s)};
  const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  need(pack?.schema==='hub-transport/1'&&pack.exit===0,'Expected a completed Hub transport run.');
  need(sha(pack.source)&&pack.source===sourceHash,'Probe source digest differs.');
  need(sha(pack.binary)&&sha(pack.stdout)&&sha(pack.filtered),'Missing digest.');
  need(typeof pack.finished==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(pack.finished)&&Number.isFinite(Date.parse(pack.finished)),'Invalid completion date.');
  const h=hubReadHeader(pack.raw), qnx=h.os==='QNX';
  need(pack.backend===h.os&&pack.id===h.nonce&&h.cpu===pack.arch,'Run header and manifest differ.');
  need(typeof pack.events==='string'&&pack.events.length<=100000,'Invalid trace size.');
  if(qnx)need(sha(pack.kev)&&sha(pack.decoded)&&pack.events,'Missing trace evidence.');
  else need(pack.kev===null&&pack.decoded===null&&pack.events==='','Host output cannot carry QNX events.');
  const lines=pack.raw.split('\n');
  need(lines.length===243&&lines[241]==='END'&&lines[242]==='','Missing or extra application rows.');
  let last=0n;
  const rows=[];
  for(const [i,[pri,word]] of report.samples.entries()){
    const predicted=engine.replay(engine.config(pri),word);
    for(const [j,[name,decision,field,active]] of report.policies.entries()){
      for(const t of predicted){
        const serial=rows.length+1,fields=lines[serial].split(' ');
        const cur=active(t.s),id=t.id,tag=t.item?t.item[field]:cur;
        const prio=(qnx&&(t.e==='D'||t.e==='K'))?-1:+pri[id-1];
        const expected=t.result?+t.result.expected:-1, observed=t.result?+t.result[decision]:-1;
        const wanted=['E',i+1,j,t.step,t.e,id,tag,prio,t.s.i,+t.s.open,cur,expected,observed].join(' ');
        need(fields.length===15&&fields.slice(0,13).join(' ')===wanted,'Unexpected event or decision at row '+(serial+1)+'.');
        need(fields.slice(13).every(s=>/^\d{1,20}$/.test(s)),'Invalid clock field.');
        const begin=BigInt(fields[13]),end=BigInt(fields[14]);
        need(begin>=last&&end>=begin,'Non-monotonic observation at '+serial+'.');
        last=end;
        rows.push({serial,sample:i,policy:j,name,step:t.step,op:t.e,id,tag,prio,issued:t.s.i,pending:t.s.open,
          active:cur,expected,observed,begin,end,line:lines[serial],queue:t.s.q.map(x=>x.id),held:t.s.x?.id||null});
      }
    }
  }
  if(qnx){
    const records=pack.events.split('\n');
    need(records.length===361,'Expected 241 application markers and 120 communication events.');
    let lastLine=0,pos=0;
    function next(op,serial){
      const s=records[pos++],m=/^([1-9]\d{0,9}) (.{1,225})$/.exec(s);
      need(m&&+m[1]>lastLine,'Missing or reordered traceprinter lines.');
      lastLine=+m[1];
      const e=hubKernelLine(m[2],h);
      need(e&&e.cpu===0&&e.op===op&&(op!=='marker'||e.serial===serial),'Unmatched trace record for event '+serial+'.');
      return s;
    }
    let previous=next('marker',0);
    for(const row of rows){
      row.before=previous;
      if(row.op==='O'||row.op==='D')row.comm=next(row.op,row.serial);
      previous=row.after=next('marker',row.serial);
    }
    need(pos===records.length,'Trailing trace data.');
  }
  return {header:h,rows,pack};
}
async function hubIntegrity(pack,sha256){
  if(await sha256(pack.raw)!==pack.stdout||await sha256(pack.events)!==pack.filtered)
    throw Error('Transcript or filtered trace digest differs.');
}
globalThis.HubTransport={header:hubReadHeader,extract:hubExtract,validate:hubValidate,integrity:hubIntegrity};
