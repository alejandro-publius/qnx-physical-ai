import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { recorded, requestPlan } from '../../web/port-decision.mjs';
import { prepare, verifyPlan } from './plan.mjs';

const data = JSON.parse(readFileSync(new URL('observations.json',import.meta.url),'utf8'));
const all = requestPlan(data,recorded(data));
const bytes = plan => Buffer.from(JSON.stringify(plan));
const cli = (...args) => spawnSync(process.execPath,
  [fileURLToPath(new URL('plan.mjs',import.meta.url)),...args], {encoding:'utf8'});

test('offline output matches the browser for all conflicts and a single library', () => {
  assert.deepEqual(prepare(),all);
  assert.equal(verifyPlan(bytes(all)),11);
  const single = cli('--library','json-c');
  assert.equal(single.status,0);
  assert.deepEqual(JSON.parse(single.stdout),requestPlan(data,recorded(data).filter(row=>row.library==='json-c')));
  assert.match(single.stderr,/No new tests were run/);
  assert.equal(verifyPlan(Buffer.from(single.stdout)),1);
  assert.throws(() => prepare('../json-c'));
  assert.throws(() => prepare('libcbor'));
});

test('accepts a reordered, cross-library subset with ordinary JSON formatting', () => {
  const subset = {...all,tasks:[all.tasks.at(-1),all.tasks[0],all.tasks[3]]};
  const reversedKeys = Object.fromEntries(Object.entries(subset).reverse());
  assert.equal(verifyPlan(Buffer.from(JSON.stringify(reversedKeys,null,4)+'\n')),3);
});

test('rejects empty, duplicated, unknown and substituted tasks', () => {
  const [first,second] = all.tasks;
  for (const tasks of [[],null,{},[null],[first,{...first}],Array(12).fill(first),
    [{...first,library:second.library}],[{...first,program:second.program}],
    [{...first,program:'unrecorded'}],[{...first,observations:second.observations}]]) {
    assert.throws(() => verifyPlan(bytes({...all,tasks})));
  }
});

test('every header, instruction and citation must agree with the trusted request', () => {
  for (const change of [
    plan => plan.state = 'completed', plan => plan.extra = true, plan => delete plan.format,
    plan => plan.holdFixed.reverse(), plan => plan.returnWith.pop(), plan => plan.purpose += '!',
    (plan,task) => task.check += '!', (plan,task) => task.releaseTag += '.1',
    (plan,task) => task.testPatch = 'file:///unused', (plan,task) => task.recipes.pop(),
    (plan,task) => task.extra = true, (plan,task) => task.observations.reverse(),
    (plan,task,log) => log.revision = '0'.repeat(40), (plan,task,log) => log.logSHA256 = '0'.repeat(64),
    (plan,task,log) => log.status = 'FAIL', (plan,task,log) => log.log = '../../unused',
    (plan,task,log) => log.extra = true
  ]) {
    const plan = prepare('json-c');
    change(plan,plan.tasks[0],plan.tasks[0].observations[0]);
    assert.throws(() => verifyPlan(bytes(plan)), /differs/);
  }
});

test('rejects duplicate JSON keys, invalid UTF-8, malformed input and oversized plans', () => {
  const text = JSON.stringify(all);
  const duplicate = text.replace('"state":','"state":"completed","state":');
  assert.throws(() => verifyPlan(Buffer.from(duplicate)),/differs/);
  for (const invalid of [Buffer.from([255]),Buffer.from('{'),Buffer.alloc(0),Buffer.alloc(262145)]) {
    assert.throws(() => verifyPlan(invalid));
  }
});

test('CLI checks a regular file and rejects symlinks, oversized inputs and mixed modes', t => {
  const dir = mkdtempSync(join(tmpdir(),'qnx-request-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const path = join(dir,'plan.json'), alias = join(dir,'alias.json');
  writeFileSync(path,bytes({...all,tasks:[all.tasks[3],all.tasks[0]]}));
  const checked = cli('--check',path);
  assert.equal(checked.status,0);
  assert.match(checked.stdout,/Verified 2 programs.*prepared retest request.*No new tests/);
  symlinkSync(path,alias);
  assert.notEqual(cli('--check',alias).status,0);
  writeFileSync(path,Buffer.alloc(262145));
  assert.notEqual(cli('--check',path).status,0);
  assert.notEqual(cli('--check',path,'--library','json-c').status,0);
});
