import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {recorded} from './verify.mjs';
import {withTree,patchFor} from './plan.mjs';
import {choose,summarizeRun} from './solve.mjs';
import {runGuard,contract} from '../keep.mjs';
import {reviewReturn} from '../review-return.mjs';
import {samples} from '../matrix.mjs';
import {restartEvidence} from '../recovery/verify.mjs';
import {withRevision,diff} from '../recovery/apps.mjs';

try{
  const args=process.argv.slice(2);
  const request=join(import.meta.dirname,'../request.json');
  const read=f=>readFileSync(f,'utf8');
  const config=existsSync(request)?JSON.parse(read(request)):null;
  const wanted=config?config.wanted:127;
  const restart=config?.format==='hub-recovery/1';
  const original=recorded().table;
  const table=restart?restartEvidence(original).table:original;
  const patch=restart?diff:patchFor,checkout=restart?withRevision:withTree;
  const {best}=choose(table,wanted,restart);
  const scope=samples.filter((s,i)=>wanted&(1<<i));
  if(config && (JSON.stringify(config.apps)!==JSON.stringify(scope.map(s=>s.id))||(!restart&&config.format!=='hub-selection/1')||best.digest!==config.digest||config.mask!==best.mask||
     read(join(import.meta.dirname,'../change.patch'))!==patch(best.mask))) throw Error('Selected patch differs from the measured source.');
  if(args.length!==0 && (args.length!==2||!['--check','--verify'].includes(args[0])))
    throw Error('Use node selection/check.mjs [--check TRUSTED_CHECKOUT | --verify REVIEW_JSON]');
  const verify=args[0]==='--verify';
  const report=verify?JSON.parse(read(args[1])):args.length?runGuard(resolve(args[1])).packet:
    checkout(best.mask,dir=>runGuard(dir).packet);
  const r=summarizeRun(report,contract(),reviewReturn,table,wanted);
  if(!args.length && (r.source!==best.digest||r.different!==0))throw Error('Unexpected reference result.');
  console.log('Selected:',scope.map(s=>s.name).join(', '));
  console.log(r.pass?'PASS':'FAIL',r.cases+' host observations in scope | '+r.missed+' missed errors | '+r.dirty+' bad controls');
  console.log('Source SHA-256',r.source);
  console.log(r.mask===null?'New source. No QNX recording for this revision.':
    'Recorded combination '+r.mask+'. '+r.different+' of 28 host rows differ from the QNX recording.');
  if(restart) {
    const entry=table.find(t=>t.digest===r.source);
    console.log('The host tests error reporting only. Follow-up reads require QNX.');
    if(entry) {
      const reads=entry.rows.filter((row,i)=>(wanted&(1<<i))&&row.next===73).length;
      console.log('Recorded QNX restart for this source: '+reads+' of '+scope.length+' follow-up reads reached the replacement service.');
      if(reads!==scope.length)process.exitCode=1;
    } else { console.log('Restart outcome unmeasured.');process.exitCode=2; }
  }
  if(!verify)writeFileSync('review.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  if(!r.pass)process.exitCode=1;
}catch(e){console.error(e.code==='EEXIST'?'Use an empty directory to keep the existing review.json.':e.message);process.exitCode=2}
