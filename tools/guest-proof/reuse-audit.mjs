// The selector sees only its starting builds. The expected answers come
// from build numbers in a separate QNX recording of the full sweep.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {samples,sha} from '../../twins/bench/i2c/matrix.mjs';
import {file,keys} from '../../twins/bench/i2c/selection/plan.mjs';
import {rec,withRevision} from '../../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel,host} from '../../twins/bench/i2c/checkout/suite.mjs';
import {assessImpact} from '../../twins/bench/i2c/checkout/impact.mjs';

function revisions(model) {
  const sweep=rec('apps.txt').trimEnd().split('\n').slice(2,-1);
  // checkoutModel already checks the manifests, compact boot and raw rows.
  // Bind every source tree to its observed client builds before any host run.
  return Array.from({length:64},(_,set)=>{
    const src=withRevision(set,(_,sources)=>sources);
    const tree=Object.fromEntries(keys.map(key=>[file(key),src[key]]));
    const apps=samples.map(({id,file:caller},index)=>{
      const offset=(set*samples.length+index)*2;
      const bin=Number(sweep[offset].split(' ')[1]);
      const ref=model.reference[bin];
      assert.equal(ref.id,id);
      const inputs=model.apps[index].deps.map(i=>sha(tree[model.paths[i]]));
      assert.deepEqual(inputs,ref.inputs,'Source mismatch at set '+set+' client '+id);
      for(const [fault,row] of ref.rows.entries()){
        assert.equal(sweep[offset+fault],set+' '+bin+' '+fault+' '+row);
      }
      return {ref,caller:src[caller]};
    });
    return {set,src,tree,apps};
  });
}

export async function auditReuse({rebuild=false}={}) {
  const model=checkoutModel();
  const versions=revisions(model);
  const totals={pairs:0,decisions:0,reused:0,changed:0,changedSameOutputs:0};
  const callerOnly={reused:0,wrongBuild:0,wrongOutcome:0};
  for(const before of versions) {
    const prior={...model,reference:before.apps.map(app=>app.ref)};
    for(const after of versions) {
      if(before===after)continue;
      const plan=await assessImpact(prior,before.tree,after.tree,sha);
      assert.equal(plan.before.known,samples.length);
      totals.pairs++;
      for(const [i,app] of plan.apps.entries()){
        const a=before.apps[i],b=after.apps[i];
        const sameBuild=a.ref.bin===b.ref.bin;
        const sameOutputs=a.ref.rows.every((row,j)=>row===b.ref.rows[j]);
        const label='set '+before.set+' to '+after.set+' / '+app.name;
        totals.decisions++;
        assert.equal(app.id,b.ref.id,label);
        assert.equal(app.after.known,sameBuild,label);
        if(app.after.known){
          assert.equal(app.after.bin,b.ref.bin,label);
          assert.equal(app.after.binary,b.ref.binary,label);
          assert.deepEqual(app.after.rows.map(row=>row.raw),b.ref.rows,label);
          totals.reused++;
        }else{
          assert.equal(app.after.pass,null,label);
          assert.deepEqual(app.after.rows,[],label);
          totals.changed++;
          if(sameOutputs)totals.changedSameOutputs++;
        }
        // Negative control. Matching the caller alone misses shared edits.
        if(a.caller===b.caller){
          callerOnly.reused++;
          if(!sameBuild)callerOnly.wrongBuild++;
          if(!sameOutputs)callerOnly.wrongOutcome++;
        }
      }
    }
  }
  let freshHost=null;
  if(rebuild){
    freshHost={platform:process.platform+' '+process.arch,
      compiler:execFileSync('cc',['--version'],{encoding:'utf8'}).split('\n')[0],
      builds:0,matchedObservations:0};
    for(const v of versions){
      const rows=host(v.src,model).data.rows;
      assert.deepEqual(rows,v.apps.flatMap(a=>a.ref.rows),'Host differs from QNX for set '+v.set);
      freshHost.builds+=v.apps.length;
      freshHost.matchedObservations+=rows.length;
    }
  }
  return {target:model.target,sets:versions.length,distinctBuilds:model.reference.length,
    sweep:sha(rec('apps.txt')),repeat:sha(rec('focused.txt')),totals,callerOnly,freshHost};
}

export function describeReuse({target,sets,distinctBuilds,totals:t,callerOnly:c,freshHost:h}){
  return [
    target+' / QEMU / simulated I²C. Recorded target data. No new guest.',
    'The selector saw only the starting revision for each comparison.',
    'All '+t.decisions+' reuse decisions matched the build IDs from the full sweep.',
    t.pairs+' ordered comparisons reuse '+distinctBuilds+' distinct QNX client builds across '+sets+' source sets.',
    t.reused+' matched. '+t.changed+' required a different build.',
    t.changedSameOutputs+' of the changes produced identical observations in both conditions.',
    'Matching only the caller would reuse '+c.wrongBuild+' wrong builds in '+c.reused+' attempts.',
    h ? h.builds+' fresh host builds matched all '+h.matchedObservations+' observations. '+h.compiler :
      'Add --host to compile and run each source set locally.'
  ].join('\n');
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  if(args.length!==new Set(args).size || args.some(a=>!['--host','--json'].includes(a))){
    console.error('Usage: node tools/guest-proof/reuse-audit.mjs [--host] [--json]');
    process.exitCode=2;
  }else{
    try {
      const result=await auditReuse({rebuild:args.includes('--host')});
      console.log(args.includes('--json')?JSON.stringify(result,null,2):describeReuse(result));
    }catch(error){
      console.error('Reuse check failed. '+error.message);
      process.exitCode=2;
    }
  }
}
