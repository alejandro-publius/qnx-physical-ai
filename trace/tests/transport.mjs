import {check,read,sha,source,engine,report} from '../capture/common.mjs';
import assert from 'node:assert/strict';
const original=JSON.parse(read('evidence/linux-queue.json'));
const {rows}=await check(original);
assert.equal(rows.length,240);
assert.deepEqual(rows.filter(r=>r.sample===1&&r.policy===0&&r.op==='D').map(r=>r.id),[2,3,1,4,5]);
for (let policy=0;policy<3;policy++){
  const sample=rows.filter(r=>r.policy===policy&&r.sample===1);
  assert.equal(sample[14].observed,policy===2?0:1);
  assert.equal(sample[18].observed,1);
}
let rejected=0;
async function reject(pack){
  await assert.rejects(()=>check(pack));rejected++;
}
for(const row of rows){
  const f=row.line.split(' ');
  // Even with recomputed hashes, changed IDs or flipped decisions must fail.
  const col=row.op==='K'?12:5;
  f[col]=col===12?String(1-Number(f[col])):String(1+(Number(f[col])%5));
  const raw=original.raw.replace(row.line,f.join(' '));
  await reject({...original,raw,stdout:sha(raw)});
}
for(const delta of [{raw:original.raw.slice(0,-4)},{source:'a'.repeat(64)},{exit:1},{stdout:'0'.repeat(64)},
   {id:'f'.repeat(32)},{arch:'other'},{backend:'QNX'},{events:'unrelated'},{raw:original.raw+original.raw}])await reject({...original,...delta});
console.log('PASS 240 actual Linux application rows. Rejected '+rejected+' damaged or inconsistent returns.');
/* Parser-only tests. These illustrative strings stay in memory. No file with
   QNX provenance is generated, imported into evidence or shown in the UI. */
const header={os:'QNX',pid:12345,scoid:1073741827,nonce:'f'.repeat(32)};
const marker=i=>'t:0x12345678 CPU:00 USREVENT:EVENT:12 STR:"HUBffffffffffffffff_'+String(i).padStart(3,'0')+'"';
const comm=op=>'t:0x12345678 CPU:00 COMM    :'+(op==='O'?'SND':'REC')+'_PULSE   scoid:0x40000003 pid:12345';
let log=['unrelated information',marker(0)],app=['HUBT1 QNX 8.0.0 x86_64 x86pc 12345 1073741827 '+header.nonce];
for(const t of rows){
  const parts=t.line.split(' ');
  if(t.op==='D'||t.op==='K')parts[7]='-1';
  app.push(parts.join(' '));
  if(t.op==='O'||t.op==='D')log.push(comm(t.op));
  log.push(marker(t.serial));
}
const raw=app.join('\n')+'\nEND\n',events=HubTransport.extract(log.join('\n'),header);
const test={...original,raw,events,backend:'QNX',arch:'x86_64',id:header.nonce,kev:sha('fixture'),decoded:sha('test'),stdout:sha(raw),filtered:sha(events)};
const mock=await check(test);
assert.equal(mock.rows.filter(t=>t.comm).length,120);
assert.equal(mock.rows.filter(t=>t.op==='K'&&t.comm).length,0);
assert.equal(events.split('\n').length,361);
const altered=[events.replace('pid:12345','pid:99999'),events.replace('40000003','40000004'),
  events.replace('SND_PULSE','REC_PULSE'),events.replace('CPU:00','CPU:01'),
  events.replace('_122','_119'),events.replace(/^\d+ /,'99999 '),events.replace('ffffffffffffffff','0000000000000000'),
  events.slice(0,-1),events.split('\n').slice(1).join('\n'),events+'\n'+events.split('\n')[1]];
for(const ev of altered)await reject({...test,events:ev,filtered:sha(ev)});
console.log('PASS parser-only communication fixtures and '+altered.length+' negative trace checks. No QNX execution.');
