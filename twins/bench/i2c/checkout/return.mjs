import {inspectCheckout,requireCheck} from './judge.mjs';

// Bind one independently checked run to the open review. A new observation
// never fills a gap in the bundled QNX archive, even when all cases pass.
export async function bindPatchResult(model,impact,packet,hash){
  // Neither input can change underneath asynchronous browser digests.
  const review=structuredClone(impact);
  const result=await inspectCheckout(structuredClone(packet),model,hash);
  const {apps,after}=review??{};
  requireCheck(['basis','target','kernel','compiler'].every(k=>review?.[k]===model[k])&&
    Array.isArray(apps)&&apps.length===result.apps.length,'Different checkout suite or incomplete patch review.');
  requireCheck(after?.source===result.source,'The checkout sources do not match the open patch.');
  requireCheck(result.disagreements===0,'The checkout rows contradict recorded QNX observations.');

  for(const [i,run] of result.apps.entries()){
    const app=apps[i],expected=app?.after;
    requireCheck(app?.id===run.id&&app.name===run.name&&Array.isArray(expected?.inputs)&&
      run.parts.length===expected.inputs.length&&run.parts.every((value,j)=>value===expected.inputs[j]),
      'The client inputs do not match the open patch.');
    const {ref,results}=run;
    if(!ref){
      requireCheck(expected.known===false&&expected.bin===null&&expected.binary===null&&
        expected.pass===null&&expected.report===null&&expected.read===null&&
        Array.isArray(expected.rows)&&!expected.rows.length,'Unmeasured inputs cannot have archived QNX results.');
      continue;
    }
    const [clean,fault]=results;
    const report=clean.cleanup===0&&clean.exit===0&&fault.cleanup===-4&&fault.exit===1;
    const read=results.every(r=>r.next===73&&r.cached===0&&r.lock===0);
    requireCheck(expected.known===true&&expected.bin===ref.bin&&expected.binary===ref.binary&&
      expected.pass===run.pass&&expected.report===report&&expected.read===read&&
      JSON.stringify(expected.rows)===JSON.stringify(results),'The recorded QNX build or observations differ.');
  }
  // Count only archived clients here. The separate returned run includes all seven.
  const total=key=>apps.filter(a=>a.after[key]===true).length;
  requireCheck(after.known===result.known&&after.unknown===apps.length-result.known&&
    review.unknown===after.unknown&&after.passed===total('pass')&&after.report===total('report')&&
    after.read===total('read'),'The archived QNX counts differ.');
  return result;
}
