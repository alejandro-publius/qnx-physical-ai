// Offline integration test. Three roles in disposable repositories, no remote push.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { createHub, ROOT } from '../lib/hub.mjs';
import { exchange } from '../lib/changes.mjs';
import { installBundle, compileBundle } from '../lib/engine.mjs';
import { recordings } from '../runtime/replay/record.mjs';
import { study } from '../web/release/model.mjs';
import { messages, expected } from '../runtime/replay/guard.mjs';

const work = mkdtempSync(join(tmpdir(),'hub-handoff-'));
const env = {...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'};
for (const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_COMMON_DIR']) delete env[key];
const run = (cwd, file, args, input) => execFileSync(file,args,{cwd,env,input,encoding:'utf8',timeout:30000});
const git = (cwd,...args) => run(cwd,'git',['-c','user.name=Local rehearsal','-c','user.email=demo@example.invalid',
  '-c','core.hooksPath=/dev/null','-c','commit.gpgSign=false',...args]).trim();
const here = name => join(work,name);
const client = cwd => createHub({registry:join(cwd,'registry'),data:join(cwd,'.hub-local')});
try {
  const maintainer=here('maintainer'), author=here('contributor'), downstream=here('downstream');
  git(work,'init','-q','maintainer');
  const owner=client(maintainer);
  owner.publish(createHub().recipe('posix-baseline@1.0.0'));
  git(maintainer,'add','registry');
  git(maintainer,'commit','-qm','Publish the baseline');
  git(work,'clone','-q','--no-hardlinks','maintainer','contributor');
  const a = client(author);
  const base = a.recipe('posix-baseline');
  const candidate = {...base,version:'1.0.1',samples:base.samples*2};
  const proposal = await exchange(a).prepare({base,candidate,contributor:'Local rehearsal',
    summary:'Double the sample count for each portable probe.'});
  const {key} = await exchange(a).inspect(proposal);
  mkdirSync(join(author,'proposals'));
  writeFileSync(join(author,'proposals',key+'.json'),JSON.stringify(proposal,null,2)+'\n');
  git(author,'add','proposals');
  git(author,'commit','-qm','Return tested workflow');
  git(maintainer,'fetch','-q',author,'HEAD');
  git(maintainer,'checkout','FETCH_HEAD','--','proposals');
  const inbox=await exchange(owner).list();
  assert.equal(inbox.pending.length,1);
  const receipt=await exchange(owner).accept(inbox.pending[0].change);
  assert.ok(receipt.repeat.passed);
  git(maintainer,'add','registry','changes');
  git(maintainer,'commit','-qm','Accept the verified change');
  git(work,'clone','-q','--no-hardlinks','maintainer','downstream');
  const b=client(downstream);
  assert.deepEqual(b.recipe(base.id),candidate);
  assert.deepEqual(b.recipe(base.id+'@1.0.0'),base);
  assert.deepEqual((await exchange(b).list()).changes,[receipt]);
  const bundle=await compileBundle(b.recipe(base.id),'host');
  const app=here('app');
  await installBundle(bundle,app);
  const report=JSON.parse(run(app,process.execPath,['.qnxhub/run.mjs',bundle.digest]));
  assert.ok((await b.check(report)).report.passed);
  assert.equal(report.digest,receipt.repeat.digest);
  const reduced=study(recordings()[0].events).shortest;
  assert.deepEqual(messages,reduced.rows);
  assert.deepEqual(expected,reduced.fixed);
  copyFileSync(join(ROOT,'runtime/replay/guard.mjs'),join(app,'guard.mjs'));
  run(app,'cc',['-std=c11','-O2','-pthread',join(ROOT,'runtime/replay/platform.c'),'-o','receiver']);
  const input=run(app,process.execPath,['guard.mjs','--input']);
  const check = mode => {
    const replies=run(app,'./receiver',['host',mode],input);
    const result=spawnSync(process.execPath,['guard.mjs','--verify'],{cwd:app,encoding:'utf8',input:replies,timeout:5000});
    assert.equal(result.status,mode==='legacy'?1:0);
    return JSON.parse(result.stdout);
  };
  const old=check('legacy'), fixed=check('fixed');
  assert.equal(old.message,5);
  assert.equal(old.replies.at(-1),fixed.replies.at(-1));
  console.log(JSON.stringify({mode:'local Git rehearsal',checkouts:3,project:base.id,from:base.version,
    to:candidate.version,proposal:key,reviewed:receipt.repeat.passed,installed:report.passed,
    digest:report.digest,target:report.target,system:report.system,arch:report.arch,samples:report.samples,
    probes:report.results.map(row=>row.id), regression:{old,fixed}},null,2));
} finally {
  rmSync(work,{recursive:true,force:true});
}
