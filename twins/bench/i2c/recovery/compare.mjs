// Compare individual contracts, even if no application meets both of them yet.
// A recommended patch must keep every edit in the candidate. Minimise additions.
export function recoveryComparison(table,a,b){
  if(table.length!==64||!Number.isInteger(a)||!Number.isInteger(b)||![table[a],table[b]].every(Boolean))
    throw Error('Select two tested source combinations.');
  const coverage=table.map(({rows,mask},i)=>{
    if(mask!==i||rows.length!==7||rows.some((r,j)=>r.id!==table[0].rows[j].id))
      throw Error('The seven sample identities must line up in all 64 recordings.');
    return rows.map(r=>({
      report:r.clean===0&&r.normal===0&&r.error===-4&&r.failure!==0,
      read:r.controlRead===73&&r.next===73&&r.lock===0&&r.cached===0
    }));
  });
  const left=coverage[a],right=coverage[b];
  const union=left.map((r,j)=>({report:r.report||right[j].report,read:r.read||right[j].read}));
  const safe=entry=>union.every((r,j)=>(!r.report||entry[j].report)&&(!r.read||entry[j].read));
  const bits=n=>[1,2,4,8,16,32].filter(bit=>n&bit);
  const candidates=table.filter(t=>(t.mask&b)===b&&safe(coverage[t.mask]))
    .sort((p,q)=>bits(p.mask^b).length-bits(q.mask^b).length||p.mask-q.mask);
  if(!candidates.length)throw Error('No recorded additive repair preserves the checks from both revisions.');
  const best=candidates[0].mask;
  const changes=entry=>left.map((r,j)=>{
    const lost=[],gained=[];
    for(const k of ['report','read']){
      if(r[k]&&!entry[j][k])lost.push(k);
      if(!r[k]&&entry[j][k])gained.push(k);
    }
    return {lost,gained};
  });
  const count=v=>v.filter(r=>r.report&&r.read).length;
  const changed=changes(right);
  const witnesses=bits(best^b).map(bit=>{
    const reduced=best^bit;
    const lost=union.findIndex((r,j)=>r.report&&!coverage[reduced][j].report||r.read&&!coverage[reduced][j].read);
    if(lost<0)throw Error('The repair contains a redundant edit.');
    return {bit,reduced,lost};
  });
  return {a,b,best,added:bits(best^b),left,right,repaired:coverage[best],changed,witnesses,
    beforePass:count(left),afterPass:count(right),bestPass:count(coverage[best]),
    lost:changed.filter(c=>c.lost.length).length,gained:changed.filter(c=>c.gained.length).length};
}
export function recoveryPatch({edits,recovery},mask){
  if(!Number.isInteger(mask)||mask<0||mask>63)throw Error('Choose a recorded edit set.');
  return (mask&32?(mask&1?recovery.pair:recovery.retry):'')+
    edits.filter((s,i)=>mask&(1<<i)&&(i!==0||!(mask&32))).join('');
}
export function recoveryNote(model,d){
  const {recovery,samples,names}=model;
  const edits=[...names,'Unlock and clear handle'];
  const label=mask=>edits.filter((_,i)=>mask&(1<<i)).join(', ')||'Original sample';
  const status=r=>(r.report?'reported':'missed')+' / '+(r.read?'read 73':'read skipped');
  const lines=['# I²C service restart review','','QNX OS 8.0.0 x86_64 · QEMU · recorded virtual service · seven sample programs',
    '','Before · '+d.a+' · '+label(d.a)+' · '+d.beforePass+'/7','',
    'After · '+d.b+' · '+label(d.b)+' · '+d.afterPass+'/7','',
    'Smallest recorded extension of the candidate preserving all checks that passed on either side · '+d.best+' · '+label(d.best)+' · '+d.bestPass+'/7',
    '','| Sample | Before | After | Extension |','| --- | --- | --- | --- |'];
  for(let j=0;j<7;j++)lines.push('| '+samples[j].name+' | '+[d.left,d.right,d.repaired].map(s=>status(s[j])).join(' | ')+' |');
  for(const w of d.witnesses)lines.push('','Without '+edits[Math.log2(w.bit)]+' (set '+w.reduced+'), '+samples[w.lost].name+' loses a required check.');
  lines.push('','## Recorded service exits','','Source rows from recovery/apps.txt in the sample kit. The program must report a failed close and a second thread must be able to read 73 from the replacement service. The clean control must also succeed.','','~~~text');
  for(const m of new Set([d.a,d.b,d.best,...d.witnesses.map(w=>w.reduced)])){
    for(const r of recovery.table[m].rows)lines.push(...r.raw);
  }
  lines.push('~~~','','Each set is a local combination of six edit groups on 4d3db29. The comparison uses prior guest runs, with no hardware or wall-clock claim.','');
  return lines.join('\n');
}
export function callerPairs(table){
  const rows=[];
  const sameLibrary=table.filter(r=>(r.mask&33)===33);
  for(const x of sameLibrary)for(const y of sameLibrary)if(x.mask<y.mask){
    const {a,b,beforePass,afterPass,best,left,right}=recoveryComparison(table,x.mask,y.mask);
    const different=left.some((r,i)=>(r.read&&r.report)!==(right[i].read&&right[i].report));
    rows.push({a,b,beforePass,afterPass,best,different});
  }
  const tied=rows.filter(r=>r.beforePass===r.afterPass);
  return {rows,equal:tied.length,trades:tied.filter(r=>r.different).length};
}
