import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSuite, sample, kitFiles, receiverKit } from '../runtime/receiver/suite.mjs';
import { reproduce } from '../runtime/receiver/check.mjs';
import { evaluate, reduce } from '../web/receiver-model.mjs';
import { sha } from '../runtime/replay/record.mjs';

const suite = makeSuite();
const { results, plan } = sample(suite);
const runs = results.map(r => evaluate(suite,r));

test('receiver suite covers all ordered words of length 1–3 over 12 inputs', () => {
  assert.equal(suite.original,255);
  assert.equal(suite.replies,6508);
  const words = new Set(suite.cases.slice(suite.original).map(rows=>JSON.stringify(rows.map(r=>r.slice(0,3)))));
  assert.equal(words.size,1884);
  for (const a of suite.alphabet) {
    assert.ok(words.has(JSON.stringify([a])));
    for (const b of suite.alphabet) {
      assert.ok(words.has(JSON.stringify([a,b])));
      for (const c of suite.alphabet) assert.ok(words.has(JSON.stringify([a,b,c])));
    }
  }
});

test('C11 reference, six mutations and standalone regressions match the shipped results', () => {
  const { recording } = reproduce(suite);
  assert.deepEqual(recording.results,results);
  assert.deepEqual(runs.map(r=>r.original),[0,32,0,0,0,0,0]);
  assert.deepEqual(runs.map(r=>r.extra),[0,601,341,252,324,124,300]);
  assert.deepEqual(runs.map(r=>r.hidden),[0,42,123,45,36,56,41]);
});

test('the five-message regression is optimal for this suite and these six faults', () => {
  const failures = runs.slice(1).map(r=>new Set(r.failures.map(f=>f.index)));
  const covered = ids => failures.every(set=>ids.some(id=>set.has(id)));
  assert.ok(covered(plan.ids));
  assert.equal(plan.ids.length,2);
  assert.equal(plan.ids.reduce((n,i)=>n+suite.cases[i].length,0),5);
  // Independently rule out any single case or any pair with fewer messages.
  const shorter = [];
  suite.cases.forEach((rows,i)=>{
    assert.equal(covered([i]),false);
    if (rows.length < 4 && failures.some(set=>set.has(i))) shorter.push(i);
  });
  for (const i of shorter) for (const j of shorter) {
    if (suite.cases[i].length+suite.cases[j].length < 5) assert.equal(covered([i,j]),false);
  }
  assert.throws(()=>reduce(suite,runs),/not caught/);
});

test('import validates the suite and derives mismatches without trusting a verdict', () => {
  const good = results[0];
  for (const edit of [{suite:'old'},{passed:true},{target:'device'},{answers:good.answers.slice(2)},
    {answers:'x0'+good.answers.slice(2)},{answers:[]}, {answers:null}])
    assert.throws(()=>evaluate(suite,{...good,...edit}),/intact/);
  const run = evaluate(suite,{...good,answers:'99'+good.answers.slice(2)});
  assert.deepEqual(run.failures,[{index:0,first:0,answers:[99]}]);
  assert.equal(run.original,1);
  assert.equal(run.extra,0);
});

test('offline kit includes checksums over the exact text of all six files', () => {
  const {SHA256SUMS,...files} = kitFiles(suite,plan);
  assert.equal(Object.keys(files).length,6);
  for (const [name,text] of Object.entries(files)) assert.ok(SHA256SUMS.includes(sha(text)+'  '+name+'\n'));
  assert.deepEqual(receiverKit(),receiverKit());
});
