import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { kind, recorded, requestPlan, rerun, runs, summarize } from '../../web/port-decision.mjs';

const data = JSON.parse(readFileSync(new URL('observations.json', import.meta.url), 'utf8'));
const rows = recorded(data);
const conflict = rows.find(row => row.name === 'test_json_patch');
const sample = (name, status = 'PASS') => ({name,status});

test('replacement and disjoint names are coverage changes even with identical pass totals', () => {
  const before = [sample('A'), sample('B','FAIL')];
  const after = [sample('B','FAIL'), sample('C')];
  for (const comparison of [runs(before,after), runs(after,before)]) {
    assert.equal(comparison.verdict, 'The test list changed');
    assert.equal(comparison.lost, 0);
    assert.equal(comparison.gained, 0);
    assert.equal(comparison.missing, 1);
    assert.equal(comparison.added, 1);
    assert.equal(comparison.shared, 1);
  }
  const none = runs([sample('A')],[sample('a')]);
  assert.deepEqual([none.shared,none.gained,none.lost,none.missing,none.added], [0,0,0,1,1]);
  assert.equal(none.verdict, 'No matching test names');
  assert.deepEqual(none.rows.map(row => row.change), ['Missing','Added']);
});

test('every status pair retains both observations and only shared passes can change', () => {
  const states = ['PASS','FAIL','SKIP','ERROR','TIMEOUT'];
  for (const left of states) for (const right of states) {
    const report = runs([sample('same',left), sample('removed')], [sample('added'), sample('same',right)]);
    const row = report.rows.find(row => row.name === 'same');
    assert.deepEqual([row.left,row.right], [left,right]);
    assert.equal(report.lost, Number(left === 'PASS' && right !== 'PASS'));
    assert.equal(report.gained, Number(left !== 'PASS' && right === 'PASS'));
    assert.equal(report.conflict, report.lost + report.gained);
    assert.equal(report.shared, 1);
    assert.equal(report.unpaired, 2);
    assert.equal(report.beforePass, 1 + Number(left === 'PASS'));
    assert.equal(report.afterPass, 1 + Number(right === 'PASS'));
  }
});

test('the verdict distinguishes a skip, failure, error or timeout from absence', () => {
  const before = ['A','B','C','D','E'].map(name => sample(name));
  const after = [sample('A','FAIL'),sample('B','SKIP'),sample('C','ERROR'),sample('D','TIMEOUT')];
  const result = runs(before,after);
  assert.deepEqual([result.lost,result.missing], [4,1]);
  for (const phrase of ['1 failed','1 skipped','1 with errors','1 timed out']) {
    assert.ok(result.verdict.includes(phrase));
  }
  for (const [state,description] of [['SKIP','skipped'],['FAIL','failed']]) {
    const {verdict} = runs([sample('A')],[sample('A',state)]);
    assert.ok(verdict.includes(description));
    assert.doesNotMatch(verdict,/missing/);
  }
  assert.equal(runs([sample('A','FAIL')],[sample('A')]).verdict, 'All named tests now pass');
  assert.equal(runs([sample('A')],[sample('A'),sample('B')]).verdict, 'The test list changed');
});

test('invalid local rows are rejected on either side', () => {
  const good = [sample('A')];
  for (const invalid of [[],[sample(' ')],[sample('A'),sample('A','SKIP')],[sample('A','UNKNOWN')],
    [sample('x'.repeat(241))],Array.from({length:5001},(_,i) => sample(String(i)))]) {
    assert.throws(() => runs(invalid,good));
    assert.throws(() => runs(good,invalid));
  }
});

test('all published conflicts export as a prepared plan with the original two log citations', () => {
  assert.deepEqual(summarize(rows), {shared:422,unpaired:1,both:389,neither:22,conflict:11});
  const plan = requestPlan(data,rows);
  assert.equal(plan.state,'prepared');
  assert.equal(plan.tasks.length,11);
  assert.equal(plan.tasks.filter(t => t.observations[1].status === 'TIMEOUT').length,5);
  assert.equal(plan.tasks.filter(t => t.observations[1].status === 'FAIL').length,6);
  for (const task of plan.tasks) {
    const row = rows.find(row => row.name === task.program && row.library === task.library);
    assert.equal(kind(row.left,row.right),'conflict');
    assert.equal(task.releaseTag,row.version);
    assert.deepEqual(task.observations, [
      ['porter','ports/'+row.library+'/logs/tests.log',row.left,row.ln],
      ['pilot','results/serial_x86_64_'+row.run+'.log',row.right,row.rn]
    ].map(([key,path,status,line]) => {
      const {repo,ref} = data.sources[key];
      return {project:repo,revision:ref,status,logSHA256:data.files[key+'/'+path],
        log:'https://github.com/'+repo+'/blob/'+ref+'/'+path+'#L'+line};
    }));
  }
  const json = rerun(data,{...conflict});
  assert.equal(json.testPatch,'https://github.com/thegoodengineers/qnx-porter/blob/'+
    data.sources.porter.ref+'/ports/json-c/qnx.patch');
  assert.deepEqual(requestPlan(data,[conflict]).tasks,[json]);
  assert.equal(plan.tasks.filter(task => task.testPatch).length,1);
});

test('no duplicate, unrelated or substituted result can enter a plan', () => {
  const match = rows.find(row => row.left === 'PASS' && row.right === 'PASS');
  assert.throws(() => requestPlan(data,[]));
  assert.throws(() => requestPlan(data,[match]));
  assert.throws(() => rerun(data,match));
  assert.throws(() => requestPlan(data,[conflict,{...conflict}]));
  assert.throws(() => requestPlan(data,[conflict,match,{...match}]));
  for (const patch of [{name:'other'}, {library:'nng'}, {version:'next'}, {run:'../other'},
    {left:'FAIL'}, {right:'TIMEOUT'}, {right:'PASS'}, {ln:conflict.ln + 1}, {rn:0}]) {
    const altered = {...conflict,...patch};
    assert.throws(() => rerun(data,altered));
    assert.throws(() => requestPlan(data,[altered]));
  }
});

test('rejects changed repository, revision, target and invalid evidence metadata', () => {
  for (const change of [
    d => d.schema++, d => d.target = 'aarch64le',
    d => d.sources.porter.ref = '0'.repeat(40), d => d.sources.pilot.ref = 'main',
    d => d.sources.pilot.repo = 'other/project', d => d.sources.porter.repo = 'owner/repo',
    d => delete d.files['porter/ports/json-c/logs/tests.log'],
    d => d.files['pilot/results/serial_x86_64_'+conflict.run+'.log'] = 'bad',
    d => d.libraries.push(d.libraries[0])
  ]) {
    const changed = structuredClone(data);
    change(changed);
    assert.throws(() => rerun(changed,conflict));
    assert.throws(() => requestPlan(changed,[conflict]));
  }
});
