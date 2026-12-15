import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {samples} from '../../twins/bench/i2c/matrix.mjs';
import {junitReports,verifyReports} from './export-junit.mjs';

const reports = verifyReports();
const source = 'twins/bench/i2c/recovery/apps.txt';
const raw = readFileSync(new URL('../../'+source,import.meta.url));
const lines = raw.toString().split('\n');
const digest = createHash('sha256').update(raw).digest('hex');
const sets = [35,61,63];

test('three reproducible suites count seven programs each and identify their recording', () => {
  assert.deepEqual(reports,junitReports());
  assert.deepEqual(reports.map(r => r.name),sets.map(set => 'set-'+set+'.xml'));
  assert.deepEqual(reports.map(r => r.passed),[4,6,7]);
  for (const {xml,passed} of reports) {
    assert.match(xml,/^<\?xml version="1.0" encoding="UTF-8"\?>/);
    assert.match(xml,/Converted from a recorded QNX guest capture/);
    assert.match(xml,/QNX 8\.0\.0 x86_64/);
    assert.match(xml,/QEMU with simulated I²C/);
    assert.ok(xml.includes('name="sha256" value="'+digest+'"'));
    assert.ok(xml.includes('tests="7" failures="'+(7-passed)+'" errors="0" skipped="0"'));
    assert.equal((xml.match(/<failure /g) || []).length,7-passed);
    assert.doesNotMatch(xml,/\s(?:time|timestamp)=/);
  }
});

test('all 21 cases point to their exact clean and fault rows, with each hidden close marked failed', () => {
  const failed = reports.map(({xml},i) => {
    // Inspect only the fixed serializer's output. The browser imports arbitrary
    // JUnit through its XML parser, never through this test's string checks.
    const cases = [...xml.matchAll(/<testcase name="([^"]+)">([\s\S]*?)<\/testcase>/g)];
    assert.deepEqual(cases.map(c => c[1]),samples.map(s => s.name));
    const failures = [];
    for (const [j,[,name,body]] of cases.entries()) {
      const cleanLine = 3 + 2*(sets[i]*samples.length+j);
      const clean = lines[cleanLine-1], fault = lines[cleanLine];
      assert.ok(body.includes(source+'#L'+cleanLine+' clean · '+clean));
      assert.ok(body.includes(source+'#L'+(cleanLine+1)+' service exit · '+fault));
      assert.equal(Number(fault.split(' ')[4]),samples[j].id);
      assert.ok(clean.endsWith(' 0 0 0 0 0 73 0 0 0'));
      const hidden = fault.endsWith(' 9 -4 0 0 0 73 0 0 0');
      assert.ok(hidden || fault.endsWith(' 9 -4 1 0 0 73 0 0 1'));
      assert.equal(body.includes('<failure '),hidden);
      if (hidden) {
        assert.match(body,/Cleanup returned -4 but the program exited 0\. Expected exit 1\./);
        failures.push(name);
      }
    }
    return failures;
  });
  assert.deepEqual(failed,[['BH1750 light sensor','SHT3x sensor','PCA9685 controller'],['LCD 1602'],[]]);
});

test('changed reports and changed guest observations are rejected independently', () => {
  assert.throws(() => verifyReports(name => {
    const bytes = readFileSync(new URL('./junit/'+name,import.meta.url));
    return name === 'set-61.xml' ? Buffer.from(bytes.toString().replace('failures="1"','failures="0"')) : bytes;
  }),/differs.*set-61\.xml/);
  assert.throws(() => junitReports(name => {
    const bytes = readFileSync(new URL('../../twins/bench/i2c/recovery/'+name,import.meta.url));
    if (name === 'apps.txt') bytes[bytes.indexOf(lines[863])] ^= 1;
    return bytes;
  }),/Changed recording: apps\.txt/);
});

test('the check command compares all bundled files without a toolchain and rejects unrelated flags', () => {
  const file = fileURLToPath(new URL('export-junit.mjs',import.meta.url));
  const run = (...args) => spawnSync(process.execPath,[file,...args],{
    cwd:tmpdir(),encoding:'utf8',env:{...process.env,PATH:''},timeout:15000
  });
  const check = run('--check');
  assert.equal(check.status,0,check.stderr);
  for (const r of reports) assert.ok(check.stdout.includes(r.name+' · '+r.passed+'/7 passed'));
  for (const args of [['--bad'],['--check','--check']]) {
    const bad = run(...args);
    assert.equal(bad.status,2);
    assert.equal(bad.stdout,'');
    assert.match(bad.stderr,/Use node/);
  }
});
