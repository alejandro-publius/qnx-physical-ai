import {lcdStream,expectedWrite,firstDifference,parseHost} from './stream.mjs';
// Check the rows rather than trusting a returned pass flag. Never execute imports.
export function lcdJob(contract,at,id){
  if(!Number.isInteger(at)||at<1||at>7794||typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id))throw Error('Invalid write position or case ID.');
  return {schema:'hub.lcd.check/1',contract,at,id};
}
export function gateCases(at){return [[0,0],[at,0],[0,1],[at,1]]}
export function inspectGate(packet,contract,job=null){
  if(!packet || packet.schema!=='hub.lcd.host-result/1'||typeof packet.source!=='string'||!/^[a-f0-9]{64}$/.test(packet.source)||
     !Array.isArray(packet.rows)||packet.rows.length!==4||Object.keys(packet).sort().join(',')!=='job,rows,schema,source')
    throw Error('Choose a four-case host result.');
  const req=packet.job;
  if(!req||JSON.stringify(req)!==JSON.stringify(lcdJob(contract,req.at,req.id)))throw Error('The test version differs.');
  if(job && JSON.stringify(job)!==JSON.stringify(req))throw Error('This result belongs to another request.');
  const stream=lcdStream();
  const rows=gateCases(req.at).map(([at,end],i)=>{
    const text=packet.rows[i];
    if(typeof text!=='string'||text.length>160)throw Error('Invalid row '+(i+1)+'.');
    const actual=parseHost(text);
    if(actual.at!==at||actual.end!==end)throw Error('Wrong scenario in host row '+(i+1)+'.');
    const expected=expectedWrite(stream,'stop',at,end);
    return {at,end,actual:actual.row,expected,why:firstDifference(actual.row,expected)};
  });
  const failed=rows.findIndex(r=>r.why!=='');
  return {rows,passed:rows.filter(r=>!r.why).length,first:failed<0?'':('Case '+(failed+1)+' · '+rows[failed].why)};
}
export function caseOrder(job){
  return gateCases(job.at).flatMap(([at,end])=>['cleanup','deferred','stop'].map(policy=>[policy,at,end]));
}
export function caseMaterial(base,job){return JSON.stringify(['hub.lcd.native/1',base,job,caseOrder(job)])}
export function caseScript(template,job,digest){
  // Only the "take" lines change in the fixed, already checked guest launcher.
  const lines=template.trimEnd().split('\n');
  const first=lines.findIndex(s=>s.startsWith('take ')),last=lines.length-1;
  if(first<4 || !lines[last].startsWith('echo "HUB-END ') || !lines.slice(first,last).every(s=>s.startsWith('take ')))
    throw Error('Unexpected observer layout.');
  lines[0]='echo "HUB-START '+job.id+' '+digest+'"';
  lines[last]='echo "HUB-END '+job.id+'"';
  lines.splice(first,last-first,...caseOrder(job).map(t=>'take '+t.join(' ')));
  return lines.join('\n')+'\n';
}
export function readNative(packet,model,job,hash){
  const ensure=(ok,message)=>{if(!ok)throw Error(message)};
  ensure(packet && packet.schema==='hub.lcd.native/1' && typeof packet.serial==='string' && packet.serial.length<4096
    && typeof packet.build==='string' && packet.build.length<1600 &&
    Object.keys(packet).sort().join(',')==='build,cpu,job,schema,serial','Choose a native test result.');
  const r=packet.job;
  ensure(r&&JSON.stringify(r)===JSON.stringify(lcdJob(model.contract,r.at,r.id)),'Different native test version.');
  ensure(!job || JSON.stringify(job)===JSON.stringify(r),'This QNX result belongs to another request.');
  const base=model.guests.find(g=>g.cpu===packet.cpu);
  ensure(base,'Unexpected guest CPU count.');
  return (async()=>{
    const digest=await hash(caseMaterial(base.plan,r));
    const observer=await hash(caseScript(base.observer,r,digest));
    const left=new Set(Object.keys(base.hashes));
    for(const line of packet.build.trimEnd().split('\n')){
      const m=/^([0-9a-f]{64})  (\S+)$/.exec(line);
      ensure(m && left.delete(m[2]),'Unexpected native build entry.');
      if(m[2].startsWith('src/bin/'))ensure(base.hashes[m[2]]===m[1],'The QNX executable differs.');
      if(m[2]==='src/observe.sh')ensure(observer===m[1],'Observer hash differs.');
    }
    ensure(!left.size,'Incomplete build manifest.');
    const lines=packet.serial.trimEnd().split('\n');
    ensure(lines.shift()==='HUB-START '+r.id+' '+digest && lines.pop()==='HUB-END '+r.id,'Wrong QNX boot or plan.');
    ensure(lines.shift()==='QNX 8.0.0 x86_64' && lines.shift()==='KERNEL '+model.kernel &&
      lines.shift()==='COMPILER '+model.compiler && lines.shift()==='GUEST cpus='+base.cpu+' parent=10','Kernel, compiler or CPU count differs.');
    const order=caseOrder(r),stream=lcdStream();
    ensure(lines.length===order.length,'A native case needs exactly 12 rows.');
    const rows=order.map(([policy,at,end],i)=>{
      const e=expectedWrite(stream,policy,at,end);
      const expected=[policy,at,end,'LCD',e.calls,e.rejected,e.byte,e.accepted,e.hash,at?-3:0,1,e.cleanup,end?9:0,0,0,e.exit,e.exit];
      const got=lines[i].split(' '),pos=expected.findIndex((v,k)=>String(v)!==got[k]);
      const fields=['policy','failure position','scenario','row type','attempt count','failed transfer','failed byte','accepted count',
        'checksum','driver status','cleanup count','cleanup status','close error','descriptor','lock','app return','process exit'];
      ensure(expected.join(' ')===lines[i],'Row '+(i+1)+' differs in '+(fields[pos]||'row format')+'.');
      return {raw:lines[i],line:i+6,at,end,policy};
    });
    return {cpu:base.cpu,token:r.id,rows,at:r.at,custom:true};
  })();
}
