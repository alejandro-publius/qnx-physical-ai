// Give the patch reviewer just the preceding revision's evidence.
// Check the resulting plan against the full archive and fresh host runs.
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {samples,sha} from '../twins/bench/i2c/matrix.mjs';
import {file,keys} from '../twins/bench/i2c/selection/plan.mjs';
import {identity} from '../twins/bench/i2c/recovery/binding.mjs';
import {rec,withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel,host} from '../twins/bench/i2c/checkout/suite.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';
import {bindPatchResult} from '../twins/bench/i2c/checkout/return.mjs';
import {requireCheck} from '../twins/bench/i2c/checkout/judge.mjs';

// Each of the six bundled edit groups enters once, with the shared fixes first.
const stages=[
  [0,'Original'],[1,'Return cleanup error'],[33,'Release lock and handle'],
  [35,'LCD 1602'],[39,'BH1750'],[47,'SHT3x'],[63,'PCA9685 wrapper']
];
const usage='node scripts/impact-trial.mjs [--recorded] [--json]';
const raw=rows=>rows.map(r=>r.raw);

export async function runImpactTrial({recorded=false}={}){
  const model=checkoutModel(),size=model.apps.length;
  const sweep=rec('apps.txt').trimEnd().split('\n').slice(2,-1);
  const revisions=[];
  let previous,matchedRows=0;
  for(const [mask,label] of stages){
    const src=withRevision(mask,(_,s)=>s);
    const tree=Object.fromEntries(keys.map(k=>[file(k),src[k]]));
    const limited={...model,reference:previous?.reference??[]};
    const plan=await assessImpact(limited,previous?.tree??tree,tree,sha);
    requireCheck(!previous||plan.before.known===size,'Incomplete preceding revision.');

    // Require exact, recorded inputs for every program before compiling any C.
    const full=await assessImpact(model,tree,tree,sha);
    requireCheck(full.after.known===size&&full.after.source===plan.after.source,
      'Unrecognized sample revision. No build attempted for '+label+'.');
    const run=recorded?null:await bindPatchResult(model,full,host(src,model),sha);
    const programs=full.apps.map(({id,name,after},i)=>{
      const offset=2*(mask*size+i);
      const rows=raw(run?run.apps[i].results:after.rows);
      for(const [fault,row] of rows.entries()){
        requireCheck(sweep[offset+fault]===mask+' '+after.bin+' '+fault+' '+row,
          label+' / '+name+' differs from the full QNX sweep.');
      }
      const hit=plan.apps[i].after;
      const prior=previous?.programs[i];
      if(hit.known){
        requireCheck(prior?.id===id&&hit.bin===prior.bin,label+' / '+name+' reused a different build.');
        for(const [fault,row] of rows.entries()){
          requireCheck(row===prior.rows[fault]&&row===hit.rows[fault].raw,
            label+' / '+name+' reused a stale observation.');
          matchedRows++;
        }
      }
      // Negative control uses the actual preceding measurement at every step.
      // It checks the caller only, ignoring the library, headers and wrapper.
      const caller=file(samples.find(s=>s.id===id).file);
      const callerOnly=previous?.tree[caller]===tree[caller];
      return {id,name,bin:after.bin,inputs:after.inputs,rows,passed:after.pass,
        reuse:hit.known,callerOnly,
        staleRows:callerOnly?rows.filter((row,j)=>row!==prior.rows[j]).length:0,
        missedPass:callerOnly&&!prior.passed&&after.pass};
    });
    const reference=programs.map(p=>model.reference.find(r=>r.bin===p.bin));
    revisions.push({mask,label,source:plan.after.source,selected:plan.after.unknown,
      reusable:plan.after.known,passed:full.after.passed,programs});
    previous={tree,reference,programs};
  }
  const [baseline,...reviews]=revisions;
  const programs=reviews.flatMap(r=>r.programs);
  const reused=programs.filter(p=>p.reuse);
  const control=programs.filter(p=>p.callerOnly);
  const summary={
    builds:programs.length,selected:programs.length-reused.length,reusable:reused.length,
    matchedRows,
    callerOnlyRows:control.flatMap(p=>p.rows).length,
    staleRows:control.reduce((n,p)=>n+p.staleRows,0),
    missedPasses:control.filter(p=>p.missedPass).length
  };
  requireCheck(matchedRows===2*reused.length&&matchedRows>0&&summary.staleRows>0,
    'Incomplete reuse comparison or missing negative control.');
  return {schema:'hub.impact-trial/1',pinned:identity.commit,basis:model.basis,
    host:recorded?null:process.platform+' '+process.arch,archive:model.target,baseline,reviews,summary};
}

export function formatTrial({host,archive,baseline,reviews,summary:s}){
  const n=baseline.programs.length;
  return [
    host?'Fresh host builds · '+host+' · simulated I²C':'Recorded observations only · no compilation',
    'Checked against '+archive+' in QEMU · no new guest',
    'Baseline excluded from totals · '+n+' programs · '+baseline.passed+' passing','',
    'Cumulative edit           Rebuild    Reuse    Passing',
    ...reviews.map(r=>r.label.padEnd(25)+String(r.selected).padStart(8)+String(r.reusable).padStart(9)+
      (r.passed+'/'+n).padStart(11)),
    '',
    s.selected+' of '+s.builds+' candidate builds selected · '+s.reusable+' eligible for reuse ('+
      Math.round(100*s.reusable/s.builds)+'%)',
    s.matchedRows+'/'+(2*s.reusable)+' reused observations matched the '+(host?'fresh host runs':'full guest recording')+'.',
    'Caller-only control would reuse '+s.staleRows+' stale observations out of '+s.callerOnlyRows+
      ' and miss '+s.missedPasses+' newly passing programs.',
    host?'The audit ran all '+(n+s.builds)+' host builds including baseline. Counts describe the plan only.':
      'These counts describe the plan for the six reviews.'
  ].join('\n');
}

async function main(args){
  if(args.length===1&&args[0]==='--help')return console.log(usage);
  requireCheck(new Set(args).size===args.length&&args.every(a=>['--recorded','--json'].includes(a)),usage);
  const report=await runImpactTrial({recorded:args.includes('--recorded')});
  console.log(args.includes('--json')?JSON.stringify(report,null,2):formatTrial(report));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main(process.argv.slice(2)).catch(error=>{
    console.error(error.code||error.status!=null?'Could not run the trial. Check Git, cc and the bundled files.':error.message);
    process.exitCode=2;
  });
}
