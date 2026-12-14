// The browser and CLI use this independent model. No native logs are used
// to derive the expected acceptance count or the client-side retry policy.
export const schedules=['CCC','BCC','ACC','BBC','BAC','ABC','AAC','BBB','BBA','BAB','BAA','ABB','ABA','AAB','AAA'];
export const policies=['Stop on error','Retry blindly','Change the ID','Keep the ID','Forget past IDs'];
export function queueExpected(policy,path,key){
  if(!schedules.includes(path)||!Number.isInteger(policy)||policy<0||policy>=5||
      !Number.isInteger(key)||key<1||key>240)throw Error('Invalid case');
  const tries=path.slice(0,policy===0?1:path.includes('C')?path.indexOf('C')+1:3);
  const arrivals=[...tries].filter(mark=>mark!=='B').length;
  const queued=policy===3?Math.min(arrivals,1):arrivals;
  const attempts=[...tries].map((mark,i)=>[key+(policy===2?i:0),...(mark==='C'?[0,0,0]:[3,-3,-4])]);
  const ignored=arrivals-queued,resets=policy===4?tries.replaceAll('C','').length:0;
  const counts=[arrivals,queued,ignored,resets,queued+1];
  return {policy,path,key,attempts,counts,queued,ignored,tries,ack:tries.endsWith('C')};
}
export function checkQueueLog(raw,plan){
  if(typeof raw!=='string'||raw.length>128*1024)throw Error('Expected a serial record under 128 KiB');
  const lines=raw.replace(/\r\n/g,'\n').split('\n');
  const markers=lines.map((s,i)=>/^HUB-(?:START|END)/.test(s)?i:-1).filter(i=>i>=0);
  const [start,end]=markers;
  if(markers.length!==2||!(end>start))throw Error('Expected exactly one guest boot');
  const header=lines[start].match(/^HUB-START ([0-9a-f]{32}) ([0-9a-f]{64})$/);
  if(!header||header[2]!==plan.id||lines[end]!=='HUB-END '+header[1])throw Error('Wrong source, order, job number or boot marker');
  if(lines[start+1]!=='QNX 8.0.0 x86_64')throw Error('Expected QNX 8.0.0 x86_64');
  if(plan.order.length!==75||end-start!==77)throw Error('Expected 75 queue cases');
  const rows=plan.order.map(([policy,path],i)=>{
    const expected=queueExpected(policy,path,plan.key);
    const line=lines[start+2+i];
    const want=['JOB',policy,path,plan.key,expected.attempts.length,...expected.attempts.map(a=>a.join(',')),...expected.counts].join(' ');
    if(line!==want)throw Error('Unexpected queue record at row '+(i+1)+' ('+policies[policy]+', '+path+')');
    const fields=line.split(' ');
    const attempts=fields.slice(5,-5).map(v=>v.split(',').map(Number));
    const counts=fields.slice(-5).map(Number);
    return {policy,path,key:plan.key,attempts,counts,queued:counts[1],ignored:counts[2],
      ack:attempts.at(-1)[2]===0,tries:path.slice(0,attempts.length),line};
  });
  return {rows,token:header[1],id:plan.id,known:plan.token===header[1],key:plan.key};
}
export function queueStats(rows,policy){
  const group=rows.filter(r=>r.policy===policy);
  if(group.length!==15||new Set(group.map(r=>r.path)).size!==15)throw Error('Incomplete schedule');
  const reachable=group.filter(r=>r.path.includes('C'));
  const confirmed=reachable.filter(r=>r.ack&&r.queued===1).length;
  const dupes=group.filter(r=>r.queued>1).length;
  const missed=group.filter(r=>!r.queued).length;
  const unsure=group.filter(r=>!r.ack).length;
  return {confirmed,dupes,missed,unsure};
}
export function validateQueueReturn(report,manifest){
  const keys=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===fields.split(' ').sort().join(',');
  if(!keys(report,'schema source nonce platform key path results')||report.schema!=='hub-queue/1'||
     report.source!==manifest||!['linux','darwin'].includes(report.platform)||!/^[a-f0-9]{32}$/.test(report.nonce)||
     !Number.isInteger(report.key)||report.key<1||report.key>240||!schedules.includes(report.path)||
     !Array.isArray(report.results)||report.results.length!==2)throw Error('Unknown host run or different kit version');
  for(const [i,policy] of [1,3].entries()){
    const group=report.results[i];
    if(!keys(group,'policy samples')||group.policy!==policy||!Array.isArray(group.samples)||group.samples.length!==15)
      throw Error('Missing before or after results');
    schedules.forEach((path,k)=>{
      const row=queueExpected(policy,path,report.key);
      const expected=[path,240,row.attempts.length,Number(row.ack),...row.counts];
      if(JSON.stringify(group.samples[k])!==JSON.stringify(expected))throw Error('Different host outcome for '+path);
    });
  }
  return report;
}
