// Standalone runner. The build embeds the original priority engine, model and trace reader above.
import {writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const baseline = [
  '/* Choose a tag for the next request. Bit n is set while tag n is reserved.',
  ' * Inputs are preferred 0..3, busy 0..15. At least one tag is free.',
  ' * Replace the function body with your own pure, deterministic policy. */',
  'static int choose_tag(int preferred, unsigned busy) {',
  '    for (int i = 0; i < 4; ++i) {',
  '        int tag = (preferred + i) % 4;',
  '        if (!(busy & (1u << tag))) return tag;',
  '    }',
  '    return -1;',
  '}',''
].join('\n');
const broken = 'static int choose_tag(int preferred, unsigned busy) { (void)busy; return preferred; }';
const engine=pulseLab(),report=pulseReport(engine);
function verifyFile(raw) {
  const {matrix}=testLab(engine,report,enumerateFive,explore);
  const v=report.verify(raw,matrix);
  if(v.reported!=="HOST"&&!v.reported.startsWith("QNX 8."))throw Error("Expected QNX 8 or HOST.");
  if(v.mode!=='ALL') throw Error('This kit requires the full --all run.');
  console.log('PASS    '+v.checks+' checks and '+v.summaries+' summaries match the model');
  console.log('Origin  '+v.reported+' (self-reported in the transcript)');
}
function candidateSource(header) {
  // Reject out-of-range tags before shifting. Decisions are judged by full identity,
  // so a different valid tag selection can still pass. Keep the control arms intact.
  return C_SOURCE.replace('static void run(',header+'\nstatic void run(')
    .replace('active = allocate_tag(issued % 4, busy);',[
      'active = rule == POLICY_CHECK ? choose_tag(issued % 4, busy) : allocate_tag(issued % 4, busy);',
      '            if (active < 0 || active > 3) fail("tag outside 0..3");'
    ].join('\n'))
    .replace('if (trace)',[
      'if (rule == POLICY_CHECK && want != alert) {',
      '                fprintf(stderr,"FAIL    Step %d | pulse R%d | active R%d | tag %d | expected %d | got %d\\n",',
      '                        j+1,held.id,issued,held.tag,want,alert);',
      '                fprintf(stderr,"Replay  %s   %.20s\\n",pri,word);',
      '                exit(3);',
      '            }',
      '            if (trace)'
    ].join('\n'));
}
function host(header) {
  const d=mkdtempSync(join(tmpdir(),'pulse-hub-'));
  try{
    const file=join(d,'priority.c'),bin=join(d,'priority');
    writeFileSync(file,header===null?C_SOURCE:candidateSource(header));
    execFileSync(process.env.CC||'cc',['-std=c11','-O2','-Wall','-Wextra','-Werror',file,'-o',bin],{timeout:30000});
    const r=spawnSync(bin,['--all'],{encoding:'utf8',timeout:45000});
    if(r.error)throw r.error;
    if(r.status!==0){process.stderr.write(r.stderr||'Regression failed.\n');process.exitCode=r.status||1;return}
    if(header!==null){
      const summaries=r.stdout.split('\n').filter(x=>/^P [12]{5} check /.test(x));
      let paths=0,kept=0;
      for(const s of summaries){
        const [, , ,n,need,falseCount,missed]=s.split(' ');
        if(+falseCount||+missed)throw Error('Wrong decision in '+s);
        paths+=+n;kept+=+need;
      }
      if(summaries.length!==32 || paths!==640512 || kept!==449432 || !r.stdout.endsWith('END\n'))throw Error('Incomplete suite.');
      console.log('PASS    Candidate C policy | 640,512 cases | 0 false alerts | 449,432 required alerts kept');
      return;
    }
    verifyFile(r.stdout);
    writeFileSync('return.txt',r.stdout,{flag:'wx'});
    console.log('Saved   return.txt  '+createHash('sha256').update(r.stdout).digest('hex').slice(0,16));
  }finally{rmSync(d,{recursive:true,force:true})}
}
function main(args) {
  if(!args.length)return host(null);
  const [cmd,file]=args;
  if(cmd==='--demo-bug'&&args.length===1)return host(broken);
  if(cmd==='--init'&&args.length===1){
    writeFileSync('policy.h',baseline,{flag:'wx'});console.log('Created policy.h. Run node pulse-kit.mjs --test policy.h');return;
  }
  if(cmd==='--test'&&args.length===2)return host(readSmall(file));
  if(cmd==='--emit'&&args.length===1){process.stdout.write(C_SOURCE);return}
  if(cmd==='--verify'&&args.length===2)return verifyFile(readSmall(file));
  if(cmd==='--example'&&args.length===1){process.stdout.write(exampleTrace(engine,report));return}
  if(cmd==='--audit'&&args.length===2){
    const a=auditTrace(readSmall(file),engine);
    console.log(JSON.stringify(a,null,2));if(a.wrong)process.exitCode=3;return
  }
  throw Error('Run without options for the host check, or use --init | --test policy.h | --demo-bug | --emit | --verify return.txt | --example | --audit events.txt');
}
try{main(process.argv.slice(2))}catch(e){
  console.error(e.code==='EEXIST'?'Keep your existing '+e.path+' and run in a fresh directory.':e.message);
  process.exitCode=1;
}
