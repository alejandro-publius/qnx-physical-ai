// Shared by the offline reviewer and CLI. Inputs are observations, never verdicts.
import {lcdStream,expectedWrite,parseHost,firstDifference} from '../lcd/stream.mjs';
import {insist,digestPattern,roles,target,jobFor,planText,scriptFor,schedule} from './protocol.mjs';

const stream=lcdStream();
const exact=(value,names)=>value && typeof value==='object' && !Array.isArray(value) &&
  JSON.stringify(Object.keys(value).sort())===JSON.stringify(names.split(' ').sort());
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const validHash=h=>typeof h==='string' && digestPattern.test(h);
const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(2,'0');
export function caseName(at,end){
  return at?'Write '+at+(end?' + cleanup':''):end?'Cleanup only':'Clean control';
}
export function explainPosition(n){
  const step=(n-1)%6, frame=stream.frames[Math.floor((n-1)/6)];
  return {step,phase:frame.phase,byte:hex(stream.writes[n-1]),part:step<3?'high':'low',
    action:['data','enable up','enable down'][step%3],instruction:frame.data?
      '“'+String.fromCharCode(frame.code)+'” · row '+(frame.line+1)+', column '+(frame.column+1):'command '+hex(frame.code)};
}

function assess(at,end,row,first,actual,raw){
  insist(Number.isInteger(first)&&first>=0&&first<=row.calls&&first<=7795&&Number.isInteger(actual)&&actual>=0&&actual<=255,
    'Invalid first byte difference.');
  if(!first){
    insist(actual===0 && stream.prefix[row.calls]===row.hash,'Byte probe and checksum disagree.');
  } else {
    insist(stream.writes[first-1]!==actual,'The reported byte is unchanged.');
    if(first===row.calls){
      const last=(Math.imul(parseInt(stream.prefix[first-1],16)^actual,16777619)>>>0).toString(16).padStart(8,'0');
      insist(last===row.hash,'Final byte and checksum disagree.');
    }
  }
  if(row.rejected && (!first||first>=row.rejected))
    insist(row.byte===(first===row.rejected?actual:stream.writes[row.rejected-1]),'Wrong rejected byte.');
  const expected=expectedWrite(stream,'stop',at,end);
  let why=firstDifference(row,expected);
  if(first)why='Write '+first+' sent '+hex(actual)+' instead of '+(first<=7794?hex(stream.writes[first-1]):'stopping')+'.';
  else if(row.rejected&&row.calls>at)why=(row.calls-at)+' later writes. Exit '+row.exit+'.';
  return {at,end,row,first,actual,raw,why,expected};
}
function summarize(source,rows){
  const failures=rows.filter(r=>r.why);
  const positions=new Set(failures.map(r=>r.at).filter(Boolean));
  const byStep=Array(6).fill(0);
  for(const n of positions)byStep[(n-1)%6]++;
  const first=failures[0]??null;
  return {source,rows,first,passed:rows.length-failures.length,byStep,positions:positions.size,
    // A clean-path byte mismatch is visible before an injected failure. Retest that byte.
    focus:first?(first.first||first.at||1):null};
}
function numeric(s){insist(/^(0|-?[1-9]\d{0,9})$/.test(s),'Malformed number.');return Number(s)}
export function checkScan(data,model){
  insist(exact(data,'format basis source host at log') && data.format==='hub.lcd.scan/1' && data.basis===model.scan &&
    validHash(data.source)&&typeof data.host==='string'&&/^(darwin|linux) [a-z0-9_]{2,16}$/.test(data.host),'Unknown host scan or version.');
  const all=data.at===null;
  insist(all||(Number.isInteger(data.at)&&data.at>=0&&data.at<=7794),'Bad scan position.');
  insist(typeof data.log==='string' && data.log.length<=2200000 && data.log.endsWith('\n'),'Missing scan log.');
  const lines=data.log.slice(0,-1).split('\n');
  insist(lines.length===(all?15590:2),'Incomplete scan.');
  const rows=lines.map((raw,i)=>{
    const fields=raw.split(' ');
    insist(raw.length<145&&fields.length===13,'Malformed scan row '+(i+1)+'.');
    const {at,end,row}=parseHost(fields.slice(0,11).join(' '));
    insist(at===(all?Math.floor(i/2):data.at) && end===i%2,'Wrong scan order at row '+(i+1)+'.');
    return assess(at,end,row,numeric(fields[11]),numeric(fields[12]),raw);
  });
  return {...summarize(data.source,rows),kind:'host',host:data.host,all};
}

function checkBuild(text,model,observer){
  const files=new Set(['bus','env',...roles].map(r=>'src/bin/hub-case-'+r).concat(['src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk']));
  const ids={};
  for(const line of text.trimEnd().split('\n')){
    const m=/^([0-9a-f]{64})  (\S+)$/.exec(line);
    insist(m&&files.delete(m[2]),'Repeated or unexpected build entry.');
    const [,digest,path]=m;
    if(path==='src/observe.sh')insist(observer===digest,'Observer differs from the schedule.');
    if(path.startsWith('src/bin/')){
      const role=path.slice('src/bin/hub-case-'.length);
      if(role!=='candidate')insist(model.pins[role]===digest,'Different QNX '+role+' binary.');
      ids[role]=digest;
    }
  }
  insist(!files.size,'Incomplete QNX build manifest.');
  return ids;
}
function controlRow(role,at,end){
  const r=expectedWrite(stream,role,at,end);
  const exit=role==='stock'?0:r.exit;
  return [role,at,end,'LCD',r.calls,at,r.byte,r.accepted,r.hash,at?-3:0,1,r.cleanup,end?9:0,0,0,exit,exit].join(' ');
}
function candidateRow(raw,at,end){
  const v=raw.split(' ');
  insist(v.length===20 && v.slice(0,4).join(' ')==='candidate '+at+' '+end+' FIRST'&&v[6]==='LCD','Invalid candidate row.');
  const [first,actual]=v.slice(4,6).map(numeric);
  // The native observer checks the service receipt before printing a row.
  const {row}=parseHost([at,end,...v.slice(7,12),v[13],v[14],0,v[18]].join(' '));
  insist(row.rejected===at&&v[12]===String(at?-3:0)&&v[13]==='1'&&v[15]===String(end?9:0)&&
    v[16]==='0'&&v[17]==='0'&&/^[01]$/.test(v[18])&&v[18]===v[19],'Inconsistent QNX service or exit status.');
  return assess(at,end,row,first,actual,raw);
}

export async function checkGuest(data,model,hash){
  insist(exact(data,'format job build serial')&&data.format==='hub.lcd.guest-review/1' &&
    typeof data.build==='string'&&data.build.length<1800&&typeof data.serial==='string'&&data.serial.length<=7200,
    'Expected a QNX contribution record.');
  const job=data.job;
  insist(job&&validHash(job.source)&&same(job,jobFor(model.basis,job.source,job.at,job.cpu,job.id)),'Source or fixture does not match.');
  const digest=await hash(planText(job));
  const ids=checkBuild(data.build,model,await hash(scriptFor(job,digest)));
  const lines=data.serial.split('\n');
  const header=['HUB-START '+job.id+' '+digest,target,'KERNEL '+model.kernel,'COMPILER '+model.compiler,'GUEST cpus='+job.cpu+' parent=10'];
  insist(same(lines.splice(0,5),header)&&lines.pop()==='HUB-END '+job.id,'Wrong plan, boot or QNX environment.');
  insist(lines.length===40,'Expected exactly 40 QNX observations.');
  const rows=schedule(job).map(([at,end],i)=>{
    const block=lines.slice(i*5,i*5+5);
    roles.slice(0,4).forEach((name,k)=>insist(block[k]===controlRow(name,at,end),'Control differs at guest row '+(5*i+k+1)+'.'));
    return {...candidateRow(block[4],at,end),block};
  });
  return {...summarize(job.source,rows),kind:'guest',job,ids};
}

export function align(scan,guest){
  insist(scan.kind==='host'&&scan.all&&guest.kind==='guest'&&guest.source===scan.source,'Choose the full scan and guest run for the same source.');
  const differences=[];
  for(const r of guest.rows){
    const host=scan.rows[r.at*2+r.end];
    if(!same(host.row,r.row)||host.first!==r.first||host.actual!==r.actual)differences.push(caseName(r.at,r.end));
  }
  return differences;
}
export function compareGuests(before,after){
  insist(before.kind==='guest'&&after.kind==='guest'&&before.job.cpu===after.job.cpu&&before.job.id!==after.job.id&&
    same(schedule(before.job),schedule(after.job)),'Compare two different boots on the same CPU profile and schedule.');
  return before.rows.map((r,i)=>({at:r.at,end:r.end,before:r,after:after.rows[i],
    change:r.why?(after.rows[i].why?'still failing':'fixed'):(after.rows[i].why?'regressed':'still passing')}));
}
export async function inspectReceipt(packet,model,hash,source=null){
  insist(exact(packet,'data digest')&&validHash(packet.digest)&&packet.data,'Expected a Hub scan or QNX return.');
  insist(packet.digest===await hash(JSON.stringify(packet.data)),'Record checksum differs. Check the original file.');
  const result=packet.data.format==='hub.lcd.scan/1'?checkScan(packet.data,model):await checkGuest(packet.data,model,hash);
  insist(source===null||source===result.source,'This result belongs to a different source file.');
  return result;
}
