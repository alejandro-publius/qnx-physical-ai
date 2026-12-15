// Exercise the shipping CLI as a black box. A rejection counts only if the
// command ran and returned the expected status and diagnostic.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha} from '../../twins/bench/i2c/matrix.mjs';
import {requireCheck as check} from '../../twins/bench/i2c/checkout/judge.mjs';
import {verifySeven} from '../../scripts/verify-seven.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const patch='climate/all-seven.patch';
const read=path=>readFileSync(path,'utf8');

export function review(hostPath,guestPath,source){
  const dir=mkdtempSync(join(tmpdir(),'hub-guest-review-'));
  try{
    const save=(name,data)=>{
      const path=join(dir,name);
      writeFileSync(path,data,{flag:'wx',mode:0o600});
      return path;
    };
    function run(name,candidate,result,status){
      const report=join(dir,name+'.json');
      const args=['scripts/review-patch.mjs',candidate,'--strict','--brief','--json',report];
      if(result)args.push('--result',result);
      const out=spawnSync(process.execPath,args,{cwd:root,timeout:30000,encoding:'utf8'});
      check(!out.error&&!out.signal&&out.status===status,'Unexpected review exit for '+name);
      if(status===2){
        check(!out.stdout&&out.stderr.startsWith('Rerun rejected.'),'Unexpected rejection for '+name);
        return {status,reason:out.stderr.trim()};
      }
      const r=JSON.parse(read(report));
      check(r.policy==='strict'&&r.decision===(status?'block':'allow')&&
        (status?/^BLOCK /m:/^PASS /m).test(out.stdout),'Unexpected verdict for '+name);
      check(r.after.known===6&&r.after.passed===6&&r.after.unknown===1&&
        r.apps.find(a=>a.id===7)?.after.known===false,'Expected an archive gap at SHT3x.');
      return {status,decision:r.decision,source:r.after.source,archived:r.after.known,
        reasons:r.reasons,result:r.result};
    }

    const host=run('host',patch,hostPath,1);
    const guest=run('guest',patch,guestPath,0);
    check(!host.result.guest&&guest.result.guest&&host.result.passed===7&&guest.result.passed===7&&
      host.source===source&&guest.source===source&&host.reasons.includes('The candidate needs new QNX evidence.'),
      'Strict review did not distinguish host and target evidence.');

    // Establish that the edited patch is valid before using it as a negative control.
    const original=read(join(root,patch));
    const limit='+#define SHT3X_FAILURE_LIMIT 3\n';
    check(original.split(limit).length===2,'Missing failure limit.');
    const changed=save('four.patch',original.replace(limit,'+#define SHT3X_FAILURE_LIMIT 4\n'));
    const edited=run('edited',changed,null,1);
    check(edited.source!==source,'The changed failure limit needs a new source identity.');
    const stale=run('stale',changed,guestPath,2);

    // Exercise both the checksum and the actual control-row check. No fixture
    // is replaced. These intentionally invalid records live only in scratch.
    const bad=JSON.parse(read(guestPath));
    const broken='0 1 APP 2 7794 9 -4 0 0 0 73 0 0 0';
    check(bad.data.serial.split('\n').includes(broken),'Missing failed LCD control.');
    bad.data.serial=bad.data.serial.replace(broken,'0 1 APP 2 7794 9 -4 1 0 0 73 0 0 1');
    const altered=run('altered',patch,save('bad.json',JSON.stringify(bad)),2);
    bad.digest=sha(JSON.stringify(bad.data));
    const resealed=run('resealed',patch,save('resealed.json',JSON.stringify(bad)),2);
    return {host,guest,edited,stale,altered,resealed};
  }finally{rmSync(dir,{recursive:true,force:true})}
}

// Optional private review of a complete check-sensor-stack run. No code
// from the supplied directory is compiled, imported or executed.
export async function reviewRun(dir){
  const path=resolve(dir);
  const run=await verifySeven(path);
  check(run.phase==='verified'&&run.guest,'A complete seven-program run with QNX serial is required.');
  const gate=review(join(path,'stack.json'),join(path,'seven-target/result.json'),run.source);
  check(gate.guest.result.checksum===run.guest.digest,'Review and guest result differ.');
  return {run,gate};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [dir,...rest]=process.argv.slice(2);
    check(dir&&!rest.length,'Use node tools/guest-proof/review.mjs RUN_DIR');
    const {run}=await reviewRun(dir);
    console.log('Rechecked '+run.guest.target+' · 7/7 passed · virtual I²C');
    console.log('BLOCK host only · PASS guest · REJECT stale and altered results');
    console.log('Serial block SHA-256 '+run.guest.serial);
    console.log('This checks a saved run. It cannot authenticate the machine or operator.');
  }catch(error){
    console.error(error.code?'Could not verify the run files.':error.message);
    process.exitCode=2;
  }
}
