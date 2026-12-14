/* Shared by the offline viewer and the CLI. Rules inferred from the queue
 * contract, independent of receiver output. Imported data never runs. */
export const cuts='ITQR';
export const paths=['C'];
for(let d=1,front=[''];d<=3;d++){
  front=front.flatMap(p=>[...cuts].map(c=>p+c));
  paths.push(...front.map(p=>p+'C'));
}
export function trialOrder(rev,only){
  const rows=paths.flatMap((s,i)=>[0,1,2].map(j=>[(i+j)%3,s]));
  if(rev)rows.reverse();
  return only?rows.filter(r=>r[1]===only):rows;
}
export function must(ok,msg){if(!ok)throw Error(msg)}
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
/* I immediately before work. T incomplete work. Q complete work. R ready.
 * If the key has already been seen, an interrupted repeat exits at 64. */
export function expected(mode,path){
  let jobs=0,tag=false,records=1;
  const turns=[];
  for(const c of path){
    const known=mode===2?jobs>0:tag;
    let tail=0;
    if(!known){
      if(mode===0){tag=true;records++}
      if(c==='T')tail=7;
      if(!'IT'.includes(c)){jobs++;records++}
      if(mode===1&&'RC'.includes(c)){tag=true;records++}
    }
    turns.push([c==='C'?0:known?64:60+cuts.indexOf(c),c==='C'?Number(known):-1,jobs,tail,records]);
  }
  turns.push([0,2,jobs,0,records],[0,0,1,0,records+(mode===2?1:2)]);
  return {turns,final:[1,jobs,0,1]};
}
function numbers(s,len,label){
  must(typeof s==='string'&&/^-?\d{1,10}(,-?\d{1,10})*$/.test(s),'Unreadable fields in '+label);
  const out=s.split(',').map(Number);
  must(out.length===len&&out.join(',')===s,'Wrong field count in '+label);return out;
}
export function decode(raw,{key,reverse=false,only='',native=false,custom=false}){
  must(typeof raw==='string'&&raw.length<=120000&&(!only||paths.includes(only)),'Unknown test selection or size');
  const lines=raw.replaceAll('\r\n','\n').trimEnd().split('\n');
  const plan=trialOrder(reverse,only);
  must(lines.length===plan.length+2&&lines.shift()==='QUEUE '+(native?'qnx-msgsend':'host-pipe')+' 16 bad-record-rejected'&&lines.pop()==='FINISHED '+plan.length,'Missing cases, platform or control record');
  const rows=plan.map(([mode,path],n)=>{
    const line=lines[n],label=mode+'/'+path;
    const tokens=line.split(' ');
    must(tokens.splice(0,4).join(' ')==='CASE '+label.replace('/',' ')+' '+key&&tokens.length===path.length+3,'Unexpected trial '+label);
    const final=numbers(tokens.pop(),4,label);
    const oracle=expected(mode,path);
    const strict=mode!==2||!custom;
    const turns=tokens.map((part,i)=>{
      const [pid,phase,reply,err,jobs,tail,records]=numbers(part,7,label);
      const stop=i<path.length-1;
      must(pid>0&&jobs>=0&&jobs<=16&&tail>=0&&tail<16&&records>=jobs&&records<=16,'Bad observer values '+label);
      must(err===(native&&stop?3:0)&&(stop?reply===-1&&(phase===64||phase===60+cuts.indexOf(path[i])):phase===0&&[0,1,2].includes(reply)),'Bad worker reply '+label);
      if(strict)must(same([phase,reply,jobs,tail,records],oracle.turns[i]),'Observation disagrees with '+label+' at step '+(i+1));
      return {pid,phase,reply,err,jobs,tail,records};
    });
    must(final.every(x=>x>=0&&x<=16),'Bad totals '+label);
    if(strict)must(same(final,oracle.final),'Final counts disagree with '+label);
    const [kept,jobs,wrong,next]=final,ack=turns[path.length-1],conflict=turns[path.length],fresh=turns[path.length+1];
    const fault=kept!==1?'Prior job lost':wrong||conflict.reply!==2||conflict.jobs!==ack.jobs?'Conflicting payload accepted':
      fresh.reply!==0||next!==1||fresh.jobs!==1?'Distinct order lost':jobs===0?'Missing job':jobs>1?'Duplicate job':
      ack.jobs!==1||ack.reply===2?'False acknowledgment':
      turns.slice(0,path.length).some(t=>t.jobs>1)?'Transient duplicate':'';
    return {mode,path,key,line,turns,final,jobs,fault};
  });
  return rows;
}
export function totals(rows){
 return [0,1,2].map(mode=>{
  const group=rows.filter(r=>r.mode===mode).sort((a,b)=>paths.indexOf(a.path)-paths.indexOf(b.path));
  const fails=group.filter(r=>r.fault);
  return {count:group.length,bad:fails.length,first:fails[0]?.path||null,missing:group.filter(r=>!r.jobs).length,duplicates:group.filter(r=>r.jobs>1).length};
 });
}
export function readGuest(text,plans){
 must(typeof text==='string'&&text.length<=120000,'Use a single QNX recording under 120 KB');
 const lines=text.replaceAll('\r\n','\n').trimEnd().split('\n');
 const h=lines.shift().match(/^HUB-START ([a-f0-9]{32}) ([a-f0-9]{64})$/);
 must(h&&lines.pop()==='HUB-END '+h[1]&&lines.shift()==='QNX 8.0.0 x86_64','Wrong boot markers or QNX target');
 const p=plans.find(p=>p.digest===h[2]);
 must(p,'This QNX log belongs to a different source revision or plan');
 const rows=decode(lines.join('\n'),{...p,native:true});
 return {token:h[1],digest:h[2],key:p.key,reverse:p.reverse,rows,stats:totals(rows)};
}
export function checkReport(obj,pins){
 must(obj&&Object.keys(obj).sort().join()==='candidate,contract,key,only,platform,raw,schema'&&obj.schema==='hub-recovery/1'&&obj.contract===pins.contract&&
   ['darwin','linux'].includes(obj.platform)&&typeof obj.candidate==='string'&&/^[a-f0-9]{64}$/.test(obj.candidate)&&
   Number.isInteger(obj.key)&&obj.key>=2&&obj.key<=999999&&typeof obj.only==='string'&&(!obj.only||paths.includes(obj.only)), 'Invalid or incompatible return');
 const custom=pins.original!==obj.candidate;
 const rows=decode(obj.raw,{key:obj.key,only:obj.only,custom});
 return {custom,rows,stats:totals(rows)};
}
