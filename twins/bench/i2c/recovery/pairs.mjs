// Recheck the native transcripts before producing a patch or the caller comparison table.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {samples} from '../matrix.mjs';
import {names,edits} from '../selection/plan.mjs';
import {recorded} from '../selection/verify.mjs';
import {restartEvidence} from './verify.mjs';
import {rec,diff} from './apps.mjs';
import {recoveryComparison,recoveryNote,recoveryPatch,callerPairs} from './compare.mjs';

function main(){
  const [arg,b,out,...rest]=process.argv.slice(2);
  const audit=arg==='--audit';
  if(audit?out!==undefined:rest.length||![arg,b].every(v=>/^(?:[0-9]|[1-5][0-9]|6[0-3])$/.test(v)))
    throw Error('Use node recovery/pairs.mjs --audit [NEW.csv] or node recovery/pairs.mjs BEFORE AFTER [NEW_DIR]. Use edit sets 0 to 63.');
  const recovery={...restartEvidence(recorded().table),pair:rec('pair.patch'),retry:rec('retry.patch')};
  const model={recovery,samples,names,edits};
  const save=(path,data)=>writeFileSync(path,data,{mode:0o600,flag:'wx'});
  if(audit){
    const audit=callerPairs(recovery.table);
    console.log('Both library edits present · 16 caller combinations · '+audit.rows.length+' distinct unordered pairs');
    console.log(audit.equal+' ties · '+audit.trades+' ties protect different devices.');
    if(b)save(b,['first,second,first_passing,second_passing,equal_totals,different_passing_samples,smallest_extension_of_second',
      ...audit.rows.map(r=>[r.a,r.b,r.beforePass,r.afterPass,r.beforePass===r.afterPass,r.different,r.best].join(','))].join('\n')+'\n');
    return;
  }
  const d=recoveryComparison(recovery.table,+arg,+b);
  const patch=recoveryPatch(model,d.best);
  if(patch!==diff(d.best))throw Error('The exported patch differs from the recorded edit set.');
  console.log('QNX 8.0.0 x86_64 · recorded service exit · '+d.beforePass+'/7 → '+d.afterPass+'/7');
  d.changed.forEach((r,i)=>{
    if(r.lost.length||r.gained.length)console.log(samples[i].name+' · lost '+(r.lost.join(', ')||'none')+' · gained '+(r.gained.join(', ')||'none'));
  });
  console.log('Keep every working check · edit set '+d.best+' · '+d.bestPass+'/7');
  if(out){
    mkdirSync(out,{mode:0o700});
    save(join(out,'review.md'),recoveryNote(model,d));
    if(patch)save(join(out,'preserve.patch'),patch);
  }
  if(d.lost)process.exitCode=1;
}
try{main()}catch(e){console.error(e.message);process.exitCode=2}
