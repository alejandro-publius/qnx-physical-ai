import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const check = fileURLToPath(new URL('../tools/pulse-guard/check.mjs', import.meta.url));
const gate = fileURLToPath(new URL('../tools/port-review/gate.mjs', import.meta.url));

function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'pulse guard '));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const run = (args, exit = 0, script = check) => {
    const r = spawnSync(process.execPath, [script, ...args], {cwd, encoding: 'utf8', timeout: 50000});
    assert.equal(r.status, exit, [r.error, r.stdout, r.stderr].join('\n'));
    return r.stdout;
  };
  const read = name => readFileSync(join(cwd, name), 'utf8');
  const header = body => writeFileSync(join(cwd, 'my guard.h'),
    'static int pulse_accept(Token event, Token active) { ' + body + ' }\n');
  return {run, read, header};
}

test('the first nine-bit collision is beyond the short recordings and appears in the host repair review', t => {
  const {run, read} = workspace(t);
  const output = run(['--junit', 'ticket.xml']);
  assert.match(output, /8-bit +60\/64 on recorded inputs · 2050\/2052 on host · first failure at R553.stale/);
  assert.match(output, /9-bit +64\/64 on recorded inputs · 2051\/2052 on host · first failure at R1065.stale/);
  assert.match(output, /Ticket +64\/64 on recorded inputs · 2052\/2052 on host/);
  assert.match(output, /PASS · selected guard lease/);
  run(['--rule', '8', '--junit', 'eight.xml'], 1);
  run(['--rule', '9', '--junit', 'nine.xml'], 1);
  assert.match(read('eight.xml'), /tests="2052" failures="2"/);
  assert.match(read('nine.xml'), /tests="2052" failures="1"/);
  const original = read('ticket.xml');
  assert.match(original, /tests="2052" failures="0"/);
  run(['--rule', '9', '--junit', 'ticket.xml'], 2);
  assert.equal(read('ticket.xml'), original);
  const candidate = run(['ticket.xml', 'nine.xml'], 1, gate);
  assert.match(candidate, /Blocker · hub.pulse.host::R1065.stale/);
  const repair = run(['ticket.xml', 'nine.xml', '--rerun', 'ticket.xml'], 0, gate);
  assert.match(repair, /2052\/2052 required passes retained/);
  assert.match(repair, /Restored · hub.pulse.host::R1065.stale/);
});

test('an editable C predicate can recover a real alert, miss a current one or report invalid output', t => {
  const {run, read, header} = workspace(t);
  const args = ['--guard', 'my guard.h'];
  header('return event.slot == active.slot && event.ticket == active.ticket;');
  assert.match(run(args), /PASS · selected guard custom/);
  header('(void)event; (void)active; return 0;');
  assert.match(run([...args, '--junit', 'mute.xml'], 1), /1026\/2052 on host · first failure at R42.current/);
  assert.match(read('mute.xml'), /Current alert R1065 was dropped/);
  header('puts("noise"); return event.slot == active.slot;');
  run([...args, '--junit', 'invalid.xml'], 2);
  assert.throws(() => read('invalid.xml'), {code: 'ENOENT'});
  run([...args, '--rule', 'lease'], 2);
  run(['--rule', '8', '--rule', '9'], 2);
  run(['--rule', '10'], 2);
  run(['--guard', 'missing.h'], 2);
});
