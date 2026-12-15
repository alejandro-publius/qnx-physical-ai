import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readEvidence} from './evidence.mjs';
import {createReview} from './engine.mjs';
import {audit} from './audit.mjs';
import {testHub} from '../../tests/helpers/http.mjs';

const data = readEvidence();
const review = createReview(data);
const run = (file, ...args) => spawnSync(process.execPath,[fileURLToPath(new URL(file,import.meta.url)),...args],
  {encoding:'utf8',timeout:15000});

test('local challenge serves the standalone review with exact CSP hashes and a home link', async t => {
  const {send} = await testHub(t);
  const {statusCode, headers, bytes} = await send('/challenge.html');
  assert.equal(statusCode, 200);
  assert.match(headers['content-type'], /^text\/html/);
  const policy = headers['content-security-policy'];
  assert.match(policy, /connect-src 'none'/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/);
  const live = bytes.toString().replaceAll('\r\n','\n');
  const original = readFileSync(new URL('../../QNX-Hub-Challenge.html',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const home = '<a href="/#home" aria-label="QNX Hub home">QNX Hub</a>';
  assert.ok(live.includes(home));
  assert.equal(live.replace(home, '<strong>QNX Hub</strong>'), original);
  for (const tag of ['script','style']) {
    const content = live.split('<'+tag+'>')[1].split('</'+tag+'>')[0];
    const hash = createHash('sha256').update(content).digest('base64');
    assert.ok(policy.includes(tag+"-src 'sha256-"+hash+"'"), tag);
  }
});

test('independent replay agrees for all 120 pairs in both directions and rejects an incorrect recommendation', () => {
  assert.deepEqual(audit(data,review),{pairs:120,ties:27,trades:27,sets:64,recovered:32,falseAccepts:31,clean:448,repeats:3});
  const incorrect = {...review, compare(a,b) {
    const result = review.compare(a,b);
    if (a === 57 && b === 39) result.best = 39;
    return result;
  }};
  assert.throws(() => audit(data,incorrect), assert.AssertionError);
});

test('the tie has an inspectable witness, the reverse loses a different program and 39 preserves both', () => {
  const c = review.compare(35,37);
  assert.deepEqual([c.beforePass,c.afterPass,c.best,c.bestPass],[4,4,39,5]);
  assert.deepEqual(c.lost,['LCD 1602']);
  assert.deepEqual(c.gained,['BH1750 light sensor']);
  assert.deepEqual(c.added,c.lost);
  assert.deepEqual(review.compare(37,35).lost,c.gained);
  assert.deepEqual(review.compare(37,39).lost,[]);
  assert.equal(review.compare(37,39).best,39);
  assert.deepEqual(review.compare(39,57).added,['LCD 1602','BH1750 light sensor']);
  const raw = data.apps.split('\n');
  for (const r of c.rows) for (const key of ['before','after','best']) {
    assert.equal(raw[r[key+'Line']-1],r[key+'Raw']);
    assert.equal(raw[r[key+'CleanLine']-1],r[key+'CleanRaw']);
  }
  for (const invalid of [35,32,31,99,NaN,37.5,'37',null]) assert.throws(() => review.compare(35,invalid));
});

test('digest pins reject changed archives, manifests and compact receipts', () => {
  for (const name of ['apps.txt','focused.txt','apps-build.sha256','focused-build.sha256',
    'records.json','evidence/two.json','evidence/four.json']) {
    assert.throws(() => readEvidence(file => {
      const bytes = readFileSync(new URL('../../twins/bench/i2c/recovery/'+file,import.meta.url));
      if (file === name) bytes[0] ^= 1;
      return bytes;
    }),/Changed recording/);
  }
});

test('bad controls, missing or misordered rows, changed targets, contradictory returns and skipped reads fail closed', () => {
  const raw = data.apps;
  const lines = raw.split('\n');
  for (const apps of [raw.replace('x86_64','aarch64'),raw.replace('HUB-END','HUB-CUT'),
    raw.replace(lines[498]+'\n',''),raw.replace(lines[498],lines[496]),
    raw.replace(lines[498],lines[498].replace('73 0 0 0','73 0 0 1')),
    raw.replace(lines[499],lines[499].replace('73 0 0 1','73 0 0 0')),
    raw.replace(lines[499],lines[499].replace('73 0 0 1','73 99 0 1')),
    raw.replace(lines[499],lines[499].replace('7794','7793')),
    raw.replace(lines[499],lines[499].replace('APP 2','APP 4')),
    raw.replace(lines[499],lines[499].replace('9 -4','9 0'))])
    assert.throws(() => createReview({...data,apps}));
});

test('every compact record is required, complete, distinct and matched field by field', () => {
  const [one,two] = data.runs;
  for (const runs of [[one,two],[one,two,one], ...data.runs.map(changed =>
    data.runs.map(r => r === changed ? {...r,block:r.block.replace('73 0 0 0','42 0 0 0')} : r))])
    assert.throws(() => createReview({...data,runs}));
});

test('a consistent counterexample changes the decision in memory and fails the pinned result audit', () => {
  // Change every occurrence of the same program and scenario, including the reruns.
  const silence = rows => rows.replaceAll(' 37 1 APP 2 7794 9 -4 1 0 0 73 0 0 1',' 37 1 APP 2 7794 9 -4 0 0 0 73 0 0 0');
  const altered = {...data,apps:silence(data.apps),runs:data.runs.map(r => ({...r,block:silence(r.block)}))};
  const changed = createReview(altered);
  const c = changed.compare(35,37);
  assert.deepEqual([c.beforePass,c.afterPass,c.lost,c.best],[3,4,[],37]);
  assert.throws(() => audit(altered,changed),assert.AssertionError);
});

test('the CLI reproduces the browser model, rejects invalid requests and checks the current self-contained build', () => {
  const ok = run('replay.mjs','35','37','--json');
  assert.equal(ok.status,0,ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout).comparison,review.compare(35,37));
  for (const args of [['37','37'],['35','3e1'],['--audit','35']])
    assert.equal(run('replay.mjs',...args).status,2);
  const build = run('build.mjs','--check');
  assert.equal(build.status,0,build.stderr);
});
