import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {decisionAudit,describe} from './decision-audit.mjs';

const result = decisionAudit();
const {decisions,example} = result;
const find = (a,b) => decisions.find(d => d.before === a && d.after === b);
const record = name => readFileSync(new URL('../../twins/bench/i2c/recovery/'+name,import.meta.url));

test('each distinct pair has both directions and the opposite loss and gain', () => {
  assert.deepEqual(result.unordered,{pairs:120,ties:27,trades:27,oneSwapped:24,twoSwapped:3});
  assert.equal(decisions.length,240);
  assert.equal(new Set(decisions.map(r => r.before+'/'+r.after)).size,240);
  for (const r of decisions) {
    assert.notEqual(r.before,r.after);
    const reverse = find(r.after,r.before);
    assert.deepEqual(reverse.lost,r.gained);
    assert.equal(reverse.beforePass,r.afterPass);
    assert.equal(r.afterPass-r.beforePass,r.gained.length-r.lost.length);
    assert.equal(r.preserves,r.lost.length === 0);
    assert.equal(r.nondecreasing,r.afterPass >= r.beforePass);
    assert.equal(r.allPassing,r.afterPass === result.programs);
  }
  assert.deepEqual(find(35,37).lost,['LCD 1602']);
  assert.deepEqual(find(37,35).lost,['BH1750 light sensor']);
});

test('nondecreasing totals miss losses on ties and improvements, including gains of two', () => {
  assert.deepEqual(result.ordered,{count:240,regressions:175,lostPasses:256,allPassing:15});
  assert.deepEqual(result.tied,{count:54,regressions:54,lostPasses:60,allPassing:0});
  assert.deepEqual(result.higher,{count:93,regressions:28,lostPasses:28,allPassing:15});
  assert.deepEqual(result.lower,{count:93,regressions:93,lostPasses:168,allPassing:0});
  assert.deepEqual(result.nondecreasing,{count:147,regressions:82,lostPasses:88,allPassing:15});
  assert.deepEqual(result.preservation,{count:65,regressions:0,lostPasses:0,allPassing:15});
  assert.deepEqual(result.allPassingSets,[63]);
  assert.equal(result.higherByTwo.regressions,4);
  assert.equal(decisions.filter(d => d.preserves && !d.allPassing).length,50);
  assert.deepEqual(result.recoveryOnly,{sets:64,accepted:32,missedFailures:31});
});

test('same starting point and score, different LCD decisions with intact clean controls', () => {
  const lines = record('apps.txt').toString().split('\n');
  const {baseline,control,candidate,repair} = example;
  const rows = [baseline,control,candidate,repair];
  assert.deepEqual(rows.map(r => [r.set,r.passed,r.line,r.exit]),
    [[35,4,500,1],[59,6,836,1],[61,6,864,0],[63,7,892,1]]);
  for (const r of rows) {
    assert.equal(r.fault,lines[r.line-1]);
    assert.equal(r.cleanLine,r.line-1);
    assert.equal(r.clean,lines[r.cleanLine-1]);
    assert.match(r.clean,/ 0 APP 2 7794 0 0 0 0 0 73 0 0 0$/);
    assert.deepEqual([r.cleanup,r.read],[-4,73]);
  }
  assert.ok(find(35,59).preserves && !find(35,59).allPassing);
  assert.deepEqual(find(35,61).lost,['LCD 1602']);
  assert.deepEqual(find(35,61).gained,['BH1750 light sensor','SHT3x sensor','PCA9685 controller']);
  assert.equal(find(35,61).best,repair.set);
  assert.deepEqual(example.added,['LCD 1602']);
});

test('no decisions are produced with an altered sweep or compact boot', () => {
  for (const changed of ['apps.txt',...result.recordings.compactBoots]) {
    assert.throws(() => decisionAudit(name => {
      const bytes = record(name);
      if (name === changed) bytes[0] ^= 1;
      return bytes;
    }),/Changed recording/);
  }
});

test('CLI works outside the repository without Git, emits reusable JSON and rejects extra arguments', () => {
  const file = fileURLToPath(new URL('decision-audit.mjs',import.meta.url));
  const run = (...args) => spawnSync(process.execPath,[file,...args],{
    cwd:tmpdir(),encoding:'utf8',env:{...process.env,PATH:''},timeout:15000
  });
  const json = run('--json');
  assert.equal(json.status,0,json.stderr);
  assert.deepEqual(JSON.parse(json.stdout),result);
  const text = run();
  assert.equal(text.status,0,text.stderr);
  assert.equal(text.stdout.trimEnd(),describe(result));
  assert.match(text.stdout,/Of 93 higher scores, 28 lose/);
  assert.match(text.stdout,/L864/);
  for (const args of [['--bad'],['--json','--json']]) {
    const bad = run(...args);
    assert.equal(bad.status,2);
    assert.equal(bad.stdout,'');
    assert.match(bad.stderr,/Use node/);
  }
});
