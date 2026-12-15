// Also runs from the standalone test kit. Only the six reviewed, pinned inputs
// for each version reach cc. Use a fresh directory with no upstream build files.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const read=name=>readFileSync(join(import.meta.dirname,name),'utf8');
const plan=JSON.parse(read('record.json'));
const hash=text=>createHash('sha256').update(text).digest('hex');
const sides=['before','after'];
function check(text,digest,path) {
  if(hash(text)!==digest)throw Error('Source differs from the recorded input at '+path);
  return text;
}

export function alarmProject() {
  const cases=sides.map(side=>{
    const {ref,files,rows}=plan[side];
    const sources={};
    for(const [path,sha] of Object.entries(files)) {
      const dir=sha===plan.before.files[path]?'before':'after';
      sources[path]=check(read('phila/'+dir+'/'+path),sha,path);
    }
    return {ref,files:sources,source:hash(JSON.stringify(Object.entries(files))),rows};
  });
  return {id:'phila',repo:plan.project,cases,basis:plan.probe,
    driver:check(read('probe.c'),plan.probe,'probe.c'),license:read('phila/LICENSE')};
}

export function runAlarms(project=alarmProject()) {
  const driver=check(project.driver,plan.probe,'probe.c');
  return sides.map((side,i)=>{
    const root=mkdtempSync(join(tmpdir(),'hub-alarm-'));
    const opts={cwd:root,timeout:15000,stdio:'pipe',maxBuffer:65536,encoding:'utf8',
      env:{PATH:process.env.PATH,TMPDIR:root,LC_ALL:'C'}};
    try {
      for(const [path,sha] of Object.entries(plan[side].files)) {
        const text=check(project.cases[i].files[path],sha,path);
        const file=join(root,path);
        mkdirSync(dirname(file),{recursive:true});
        writeFileSync(file,text,{flag:'wx'});
      }
      writeFileSync(join(root,'probe.c'),driver,{flag:'wx'});
      execFileSync('cc',['-std=c11','-O2','-Iinclude','probe.c','src/core/news2.c',
        'src/core/beds.c','src/core/scenario.c','-o','probe'],opts);
      return execFileSync('./probe',[],opts).trim().split('\n');
    } finally { rmSync(root,{recursive:true,force:true}); }
  });
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const actual=runAlarms();
  for(const [i,side] of sides.entries()) {
    console.log(side,plan[side].ref);
    console.log(actual[i].join('\n'));
    if(JSON.stringify(actual[i])!==JSON.stringify(plan[side].rows)) {
      console.error('Host output differs from the saved run.');process.exitCode=1;
    }
  }
  if(!process.exitCode)console.log('Both host runs reproduced the saved events. The earlier version clears an alarm on sensor loss.');
}
