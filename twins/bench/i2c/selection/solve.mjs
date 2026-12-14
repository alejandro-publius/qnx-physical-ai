// The search has no hardcoded mapping from a sample to the patch it needs.
// Only observed exits, library returns and clean controls decide coverage.
export const population=n=>n.toString(2).replaceAll('0','').length;
export const covered=rows=>rows.reduce((mask,r,i)=>
  r.clean===0 && r.normal===0 && r.error===-4 && r.failure!==0 ? mask|(1<<i) : mask,0);
export const recovered=rows=>covered(rows)&rows.reduce((mask,r,i)=>
  r.controlRead===73&&r.next===73&&r.lock===0&&r.cached===0 ? mask|(1<<i) : mask,0);
export function choose(table,wanted,restart=false) {
  const count=restart?64:32,pass=restart?recovered:covered;
  if(!Number.isInteger(wanted) || wanted<1 || wanted>127) throw Error('Pick at least one sample.');
  if(!Array.isArray(table)||table.length!==count||table.some((r,i)=>r.mask!==i||r.rows.length!==7))
    throw Error('Expected the complete '+count+' × 7 sweep.');
  const candidates=table.filter(s=>(pass(s.rows)&wanted)===wanted);
  candidates.sort((a,b)=>population(a.mask)-population(b.mask)||a.mask-b.mask);
  if(!candidates.length)throw Error('No tested combination covers this selection.');
  const best=candidates[0];
  const losses=[1,2,4,8,16,32].filter(b=>b&best.mask).map(b=>{
    const mask=best.mask^b;
    const lost=wanted&~pass(table[mask].rows);
    if(!lost)throw Error('A smaller combination passes.');
    return {bit:b,mask,lost};
  });
  return {best,candidates:candidates.length,ties:candidates.filter(s=>population(s.mask)===population(best.mask)).length,losses};
}
export function summarizeRun(packet,contract,reviewReturn,table,wanted){
  if(packet.kind!=='checkout')throw Error('Choose a checkout report from this kit.');
  const [checked]=reviewReturn(packet,contract);
  const included=table.find(r=>r.digest===checked.source);
  const rows=packet.runs[0].observations;
  const sampleIDs=[1,5,6,2,4,7,8];
  const relevant=rows.filter(r=>(1<<sampleIDs.indexOf(r[0]))&wanted);
  const missed=relevant.filter(r=>r[2] && (r[6]!==-4||r[7]===0));
  const dirty=relevant.filter(r=>!r[2] && (r[6]!==0||r[7]!==0));
  const different=included?rows.filter(r=>{
    const ref=included.rows[sampleIDs.indexOf(r[0])];
    return r[3]!==ref.calls || r[6]!== (r[2]?ref.error:ref.normal) || r[7]!== (r[2]?ref.failure:ref.clean);
  }).length:null;
  return {mask:included?.mask??null,dirty:dirty.length,missed:missed.length,different,
    cases:relevant.length,pass:dirty.length===0&&missed.length===0,source:checked.source};
}
