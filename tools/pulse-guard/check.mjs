// Compare the exact recorded inputs with a longer, live two-process host run.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {archive} from '../../trace/examples/fifo/native/verify.mjs';

const source = fileURLToPath(new URL('./sweep.c', import.meta.url));
const rules = ['8', '9', 'lease'];
const usage = 'node tools/pulse-guard/check.mjs [--rule 8|9|lease | --guard ./my-guard.h] [--junit NEW.xml]';
const last = 1026;

function run(program, args, cwd) {
  const r = spawnSync(program, args, {cwd, encoding: 'utf8', timeout: 35000});
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error((r.stderr || 'Probe stopped before completion').slice(0, 800));
  return r.stdout;
}

function capture(header) {
  const flags = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-pedantic'];
  if (header !== undefined) {
    const path = realpathSync(header);
    if (!statSync(path).isFile() || /["\\\r\n]/.test(path)) throw Error('Expected a local C header.');
    flags.push('-DHUB_GUARD="' + path + '"');
  }
  const dir = mkdtempSync(join(tmpdir(), 'hub-pulse-'));
  try {
    const exe = join(dir, 'sweep');
    run(process.env.CC || 'cc', [...flags, source, '-o', exe], dir);
    return run(exe, [], dir);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

function decode(text, custom) {
  const lines = text.split('\n');
  assert.equal(lines.length, last + 3, 'Incomplete host sweep');
  assert.equal(lines.shift(), 'PULSE-SWEEP 1 HOST');
  assert.equal(lines.pop(), '');
  assert.equal(lines.pop(), 'END');
  const keys = custom ? [...rules, 'custom'] : rules;
  return lines.map((line, i) => {
    const gap = i + 1, slot = gap % 2, gen = 1 + Math.floor(gap / 2), ticket = 1 - slot;
    // Independently predict each alias by counting reuses, without a bit mask.
    const expected = [gap, slot, gen, ticket, +(gap % 512 === 0), 1, +(gap % 1024 === 0), 1, 0, 1];
    const fields = line.split(' ');
    assert.equal(fields.length, custom ? 12 : 10, 'Unexpected fields at gap ' + gap);
    assert.equal(fields.slice(0, 10).join(' '), expected.join(' '), 'Host disagrees at gap ' + gap);
    if (custom) assert.match(fields.slice(10).join(' '), /^[01] [01]$/);
    const decisions = {};
    for (const [j, key] of keys.entries()) {
      decisions[key] = {stale: fields[4 + 2*j] === '1', valid: fields[5 + 2*j] === '1'};
    }
    return {gap, slot, gen, ticket, decisions};
  });
}

function matchRecordings(boots, sweep) {
  return boots.flatMap(boot => boot.rows.map(r => {
    const row = sweep[r.gap - 1];
    assert.deepEqual([r.slot, r.gen, r.old, r.ticket], [row.slot, row.gen, 0, row.ticket]);
    for (const rule of rules) {
      const {stale, valid} = Pairs.score(r, rule, null);
      assert.deepEqual(row.decisions[rule], {stale, valid}, 'Recording mismatch at R' + r.active);
    }
    return row;
  }));
}

function results(rows, key) {
  return rows.flatMap(row => {
    const {stale, valid} = row.decisions[key];
    const id = 'R' + (41 + row.gap);
    return [
      {name: id + '.stale', failure: stale && 'R41 was accepted as ' + id},
      {name: id + '.current', failure: !valid && 'Current alert ' + id + ' was dropped'}
    ];
  });
}

function junit(checks) {
  // Stable identities let Hub compare different predicates on the same inputs.
  const failed = checks.filter(t => t.failure).length;
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<testsuite name="Host pulse sweep" tests="' + checks.length + '" failures="' + failed + '">',
    ...checks.map(t => '  <testcase classname="hub.pulse.host" name="' + t.name + '">' +
      (t.failure ? '<failure message="' + t.failure + '"/>' : '') + '</testcase>'),
    '</testsuite>', ''].join('\n');
}

function main() {
  const {values, tokens} = parseArgs({tokens: true, options: {
    rule: {type: 'string'}, guard: {type: 'string'}, junit: {type: 'string'}, help: {type: 'boolean'}
  }});
  if (values.help) {
    console.log(usage + '\nOnly use --guard with your own trusted C code. The command compiles and runs it locally.');
    return 0;
  }
  const custom = values.guard !== undefined;
  const key = custom ? 'custom' : (values.rule ?? 'lease');
  if ((custom && values.rule !== undefined) || (!custom && !rules.includes(key)) ||
      tokens.length !== Object.keys(values).length || values.junit === '' || values.guard === '') throw Error(usage);
  const boots = archive().slice(2);
  const sweep = decode(capture(values.guard), custom);
  const matched = matchRecordings(boots, sweep);
  console.log('QNX 8 recordings verified · 32 pairs through R553 · 8 distinct gaps');
  console.log('Fresh host run · POSIX pipes · R41 held through R1067 · identity checks only');
  const selected = results(sweep, key);
  const blocked = selected.some(t => t.failure);
  for (const rule of (custom ? [...rules, 'custom'] : rules)) {
    const recorded = results(matched, rule);
    const checks = rule === key ? selected : results(sweep, rule);
    const failures = checks.filter(t => t.failure);
    const label = {8: '8-bit', 9: '9-bit', lease: 'Ticket', custom: 'Custom'}[rule];
    console.log(label.padEnd(7) + ' ' + recorded.filter(t => !t.failure).length + '/' + recorded.length +
      ' on recorded inputs · ' + (checks.length - failures.length) + '/' + checks.length +
      ' on host' + (failures.length ? ' · first failure at ' + failures[0].name : ''));
  }
  if (values.junit) writeFileSync(values.junit, junit(selected), {flag: 'wx', mode: 0o600});
  console.log((blocked ? 'BLOCK' : 'PASS') + ' · selected guard ' + key);
  return blocked ? 1 : 0;
}

try { process.exitCode = main(); }
catch (error) { console.error('Check failed · ' + error.message); process.exitCode = 2; }
