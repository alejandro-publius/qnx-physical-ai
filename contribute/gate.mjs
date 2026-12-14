import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {sha} from '../lcd/source.mjs';
import {candidate} from './prepare.mjs';
import {scan} from './scan.mjs';
import {load,wrap,save,settings} from './records.mjs';
import {inspectReceipt,caseName} from './review.mjs';
import {revisionDiff,lcdJUnit,lcdNote} from './delta.mjs';

async function main(){
  const args=process.argv.slice(2);
  const strict=args[0]==='--strict';
  if(strict)args.shift();
  const [a,b,out]=args;
  if(![2,3].includes(args.length)||args.some(s=>!s||s.startsWith('--')))
    throw Error('Use node contribute/gate.mjs [--strict] BEFORE AFTER [NEW_FOLDER]. Supply trusted .c or .patch files, or saved .json or .json.gz scans.');
  if(out&&existsSync(out))throw Error('Choose a new folder for this comparison.');
  const model=settings();
  const readSide=async file=>{
    const source=/\.json(?:\.gz)?$/.test(file)?null:candidate(file);
    const packet=source===null?load(file):wrap(scan(source));
    const result=await inspectReceipt(packet,model,sha,source===null?null:sha(source));
    return {...result,packet};
  };
  const d=revisionDiff(await readSide(a),await readSide(b));
  const {regressed,fixed,failing}=d.counts;
  const rejected=regressed>0||(strict&&failing>0);
  if(out){
    mkdirSync(out,{mode:0o700});
    const put=(path,buf)=>writeFileSync(join(out,path),buf,{flag:'wx',mode:0o600});
    save(join(out,'before.json'),d.left.packet);
    save(join(out,'after.json'),d.right.packet);
    put('review.md',lcdNote(d));
    put('junit.xml',lcdJUnit(d,strict));
  }
  console.log('LCD · '+d.left.host+' · '+d.beforePass+' → '+d.afterPass+' passed of 15590');
  console.log(regressed+' new failures, '+fixed+' fixed, '+failing+' still failing ('+d.changedFailures.length+' changed).');
  for(const k of ['regressed','fixed','failing']){
    if(!d.groups[k].length)continue;
    const i=d.groups[k][0],r=d.right.rows[i];
    console.log(caseName(r.at,r.end)+' · '+k+' · '+(d.left.rows[i].why||'pass')+' → '+(r.why||'pass'));
  }
  console.log((rejected?'FAIL':'PASS')+' · '+(strict?'all cases must pass':'new failures only'));
  if(rejected)process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=2});
