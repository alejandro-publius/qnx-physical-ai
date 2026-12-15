// Rehearse the documented CLI exchange in isolated copies. No Git remote,
// server, SDK, device or prior local releases are needed.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const tmp=mkdtempSync(join(tmpdir(),'qnx-hub-exchange-'));

function checkout(name) {
  const dir=join(tmp,name);
  for(const file of ['hub.mjs','lib','runtime','web','genome','registry','twins/bench/i2c','climate']) {
    cpSync(join(root,file),join(dir,file),{recursive:true});
  }
  return dir;
}
function cli(cwd,...args) {
  const result=spawnSync(process.execPath,['hub.mjs',...args],{cwd,encoding:'utf8'});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error(result.stderr || 'The command stopped before producing a result.');
  return JSON.parse(result.stdout);
}

try {
  const author=checkout('author');
  const reviewer=checkout('reviewer');
  const recipient=checkout('recipient');
  const first=join(tmp,'caller-repair.json');
  const second=join(tmp,'sensor-repair.json');
  const damaged=join(tmp,'damaged.json');
  const publicPatch='climate/all-seven.patch';
  const hostRun='climate/verified/seven-host.json';
  const qnxRun='climate/verified/seven-qnx.json';

  const v1=cli(author,'propose-repair','--callers',first);
  assert.equal(v1.revision,1);
  const inspect=cli(reviewer,'inspect-repair',first);
  assert.equal(inspect.digest,v1.digest);
  assert.equal(inspect.checkedPrograms,7);
  assert.equal(inspect.accepted,false);
  assert.equal(existsSync(join(reviewer,'sample-releases')),false);
  const altered=JSON.parse(readFileSync(first,'utf8'));
  altered.data.observations[0].rows.pop();
  writeFileSync(damaged,JSON.stringify(altered));
  assert.throws(()=>cli(reviewer,'accept-repair',damaged),/observations/);
  assert.equal(cli(reviewer,'accept-repair',first).accepted,true);
  assert.throws(()=>cli(reviewer,'accept-repair',first),/history/);
  assert.deepEqual(cli(author,'repairs'),[]);
  console.log('The maintainer checked v1, rejected an altered observation and accepted the original once.');

  // Send the reviewed release back through the same file format. A source
  // change breaks one match even though the other six inputs are identical.
  cli(author,'accept-repair',first);
  assert.throws(()=>cli(author,'propose-repair',publicPatch,second),/Missing QNX/);
  assert.throws(()=>cli(author,'propose-repair',publicPatch,second,hostRun),/host run/);
  assert.equal(existsSync(second),false);
  const v2=cli(author,'propose-repair',publicPatch,second,qnxRun);
  assert.equal(v2.parent,v1.digest);
  assert.equal(v2.revision,2);
  assert.equal(v2.evidence,'QNX rerun');
  assert.equal(cli(reviewer,'inspect-repair',second).digest,v2.digest);
  assert.equal(cli(reviewer,'accept-repair',second).digest,v2.digest);
  console.log('The sensor edit needed a new QNX result. The host result could not fill it.');

  assert.throws(()=>cli(recipient,'accept-repair',second),/history/);
  cpSync(join(reviewer,'sample-releases'),join(recipient,'sample-releases'),{recursive:true});
  const history=cli(recipient,'repairs');
  assert.deepEqual(history.map(r=>r.digest),[v1.digest,v2.digest]);
  assert.deepEqual(history,cli(reviewer,'repairs'));
  console.log('A third checkout rechecked both releases in order from the two saved JSON files.');
} finally {
  rmSync(tmp,{recursive:true,force:true});
}
