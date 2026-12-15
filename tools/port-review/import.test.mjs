import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { compare, extract, localReader, pilotLog, porterLog, run, summary, verify } from './import.mjs';

const manifest = JSON.parse(readFileSync(new URL('observations.json', import.meta.url), 'utf8'));
const logs = {
  porter: [
    '$ run /build/example/tests',
    'PASS  one (exit 0); its own cases: 42/42 passed',
    'FAIL  two (exit None)',
    'PASS  three (exit 0)',
    '2/3 completed'
  ].join('\r\n'),
  pilot: [
    'startup',
    'PPTEST-BEGIN QNX guest 8.0.0 x86_64',
    'PPTEST-LIB other 1',
    'PPTEST other one SKIP rc=77',
    'PPTEST-LIB example 3',
    'PPLOG pendingPPTEST example one PASS rc=0',
    'PPTEST example two TIMEOUT rc=137',
    'PPTEST example Three FAIL rc=1',
    'PPTEST-END'
  ].join('\n')
};

function fixture() {
  const ports = [
    'library,version,build_system,arch,build_result,tests_passed,tests_total,note',
    'example,v2,make,aarch64le,built,3,3,',
    'example,v1,make,x86_64,built,2,3,"one, ""two"""'
  ];
  return new Map([
    ['porter/results/ports.csv', ports.join('\r\n')],
    ['pilot/results/selection.json', JSON.stringify({cpu:'x86_64', runs:{example:'r1'}})],
    ['pilot/ports/example/recipe.json', JSON.stringify({
      name:'example', ref:'v1', cpus:{x86_64:{result:'built'}}
    })],
    ['porter/ports/example/logs/tests.log', logs.porter],
    ['pilot/results/serial_x86_64_r1.log', logs.pilot]
  ]);
}

test('extracts only the selected target and block, with exact names and physical line numbers', () => {
  const rows = extract(fixture());
  assert.deepEqual(rows, [{name:'example', version:'v1', run:'r1', tests:[
    ['one','PASS',2,'PASS',6], ['two','FAIL',3,'TIMEOUT',7],
    ['three','PASS',4,null,0], ['Three',null,0,'FAIL',8]
  ]}]);
  assert.deepEqual(summary(rows), {
    libraries:1, porter:{PASS:2,FAIL:1}, pilot:{PASS:1,TIMEOUT:1,FAIL:1},
    porterOnly:1, pilotOnly:1, shared:2, bothPass:1, onePass:0, neitherPass:1
  });
});

test('rejects malformed, duplicate, extra and partial PortPilot records', () => {
  for (const [from,to] of [
    ['x86_64','aarch64le'], ['other 1','other 2'], ['example 3','example 2'],
    ['example two','example one'], ['example two','other two'], ['TIMEOUT','UNKNOWN'],
    ['PASS rc=0','PASS rc=1'], ['rc=137',''], ['PPTEST-END',''],
    ['PPTEST-END','PPTEST-LIB example 1\nPPTEST-END'],
    ['PPTEST-END','PPTEST-END\nPPTEST example extra PASS rc=0'],
    ['PPLOG pending','PPTEST example repeat PASS rc=0'], ['PPLOG pending','junk'],
    ['PPTEST example Three FAIL rc=1','unrelated diagnostic']
  ]) assert.throws(() => pilotLog(logs.pilot.replace(from,to)), /PortPilot|Duplicate test/);
});

test('rejects malformed Porter records, duplicate names, missing results and footer drift', () => {
  for (const [from,to] of [
    ['/example/','/other/'], ['PASS  one','PASS one'], ['FAIL  two','FAIL  one'],
    ['FAIL  two','UNKNOWN  two'], ['exit None','exit 0'], ['2/3','1/3'],
    ['PASS  three (exit 0)','diagnostic'], ['2/3','PASS  extra (exit 0)\n2/3']
  ]) assert.throws(() => porterLog(logs.porter.replace(from,to), 'example', {passed:'2',total:'3'}));
});

test('requires matching recipe, CSV tag and build, run selection and full file set', () => {
  for (const [suffix,from,to] of [
    ['recipe.json','v1','v2'], ['recipe.json','built','failed'], ['recipe.json','example','other'],
    ['selection.json','r1','../r1'], ['selection.json','x86_64','aarch64le'],
    ['ports.csv','x86_64','aarch64le'], ['ports.csv','aarch64le','x86_64'],
    ['ports.csv','built,2,3','built,3,3'], ['ports.csv','"one','"bad"one']
  ]) {
    const files = fixture();
    const path = [...files.keys()].find(path => path.endsWith(suffix));
    files.set(path,files.get(path).replace(from,to));
    assert.throws(() => extract(files));
  }
  const files = fixture();
  files.set('pilot/results/extra.log', logs.pilot);
  assert.throws(() => extract(files), /Unaccounted/);
  files.delete('pilot/results/serial_x86_64_r1.log');
  assert.throws(() => extract(files), /Missing/);
});

test('comparison ignores order but detects same-count substitutions, duplicates and omissions', () => {
  const recorded = manifest.libraries;
  compare(recorded, recorded.toReversed().map(lib => ({...lib,tests:lib.tests.toReversed()})));
  for (const mutate of [
    rows => rows.pop(), rows => rows.push(rows[0]), rows => rows[0].tests.pop(),
    rows => rows[0].tests.push(rows[0].tests[0]), rows => rows[0].version += '-other',
    rows => rows[0].run += '1', rows => rows[0].tests[0][0] += '-other',
    rows => rows[0].tests[0][1] = 'TIMEOUT', rows => rows[0].tests[0][2]++,
    rows => rows[0].tests[0][3] = 'SKIP', rows => rows[0].tests[0][4]++
  ]) {
    const changed = structuredClone(recorded);
    mutate(changed);
    assert.throws(() => compare(recorded,changed));
  }
});

test('rejects source redirection, path injection and pin drift before requesting any file', async () => {
  let reads = 0;
  for (const mutate of [
    m => m.sources.pilot.repo = 'untrusted/repo', m => m.sources.porter.ref = 'main',
    m => m.target = 'aarch64le', m => m.schema++, m => m.files['pilot/../outside'] = '0'.repeat(64),
    m => delete m.files['porter/results/ports.csv'], m => m.files['porter/results/ports.csv'] = '0'.repeat(64)
  ]) {
    const changed = structuredClone(manifest);
    mutate(changed);
    await assert.rejects(verify(changed, () => { reads++; }), /inventory|revision/);
  }
  assert.equal(reads,0);
  await assert.rejects(verify(manifest, () => Buffer.from('changed bytes')), /SHA-256/);
});

test('local reads reject traversal, encoded separators and absolute paths', () => {
  const read = localReader(fileURLToPath(new URL('../',import.meta.url)));
  for (const path of ['../example','pilot/../example','/etc/file','pilot/%2e%2e/file',
    'pilot//file','pilot/..\\file','pilot/file?x','pilot/.']) {
    assert.throws(() => read(path), /Invalid input path/);
  }
  assert.deepEqual(JSON.parse(read('port-review/observations.json')),manifest);
});

test('only the explicit fetch flag can contact the pinned host and redirects are refused', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url,options) => {
    requests.push({url,options});
    return new Response('deliberately changed');
  });
  for (const args of [[], ['--fetch','x'], ['--unknown'], ['a','b']]) {
    await assert.rejects(run(args), /Usage/);
  }
  assert.match(await run(['--help']), /Usage/);
  await assert.rejects(run([fileURLToPath(new URL('./',import.meta.url))]));
  assert.equal(requests.length,0);
  await assert.rejects(run(['--fetch']), /SHA-256/);
  assert.equal(requests.length,1);
  const {url,options} = requests[0];
  const [source,...parts] = Object.keys(manifest.files).sort()[0].split('/');
  const pin = manifest.sources[source];
  assert.equal(url, 'https://raw.githubusercontent.com/' + pin.repo + '/' + pin.ref + '/' + parts.join('/'));
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit');
});
