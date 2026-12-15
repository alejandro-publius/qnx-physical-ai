import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function replay(input, expected) {
  const result = spawnSync(process.execPath, [
    fileURLToPath(new URL('../hub.mjs', import.meta.url)), 'replay-limit', ...input.split(' ')
  ], {encoding:'utf8', timeout:30000});
  assert.ifError(result.error);
  assert.equal(result.status,expected,result.stderr);
  if (expected === 2) {
    assert.equal(result.stdout,'');
    return result.stderr;
  }
  return JSON.parse(result.stdout);
}

test('Clock check honors an inclusive p99 limit without changing the archived release', () => {
  const fail = replay('clock-check@1.1.0 clock 250',1);
  const pass = replay('clock-check@1.1.0 clock 251',0);
  assert.deepEqual([fail.met,pass.met,pass.total],[0,2,2]);
  assert.equal(fail.releaseLimitNs,1000000);
  assert.equal(pass.newExecution,false);
  assert.equal(fail.bundle,pass.bundle);
  assert.deepEqual(pass.boots.map(r => r.p99Ns),[251,251]);
  assert.notEqual(pass.boots[0].capture,pass.boots[1].capture);
  assert.deepEqual(fail.boots.map(b => b.capture),pass.boots.map(b => b.capture));
});

test('Trial isolates a single probe and distinguishes partial coverage from bad input', () => {
  const mixed = replay('posix-baseline@1.0.0 mutex 294',1);
  assert.equal(mixed.met,1);
  assert.equal(mixed.releaseLimitNs,null);
  assert.deepEqual(mixed.boots.map(r => r.wouldMeetLimit),[false,true]);
  assert.match(replay('clock-check@1.0.0 clock 251',2),/recordings/);
  assert.match(replay('clock-check clock 251',2),/id@version/);
  assert.match(replay('clock-check@1.1.0 pipe 251',2),/probe/);
  for (const n of ['0','251.1','10000000001','1e3'])
    assert.match(replay('clock-check@1.1.0 clock '+n,2),/whole number/);
});
