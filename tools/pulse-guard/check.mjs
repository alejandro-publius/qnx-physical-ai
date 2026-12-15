// Check archived QNX runs without a compiler, or build a local POSIX control.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {archive} from '../../trace/examples/fifo/native/verify.mjs';
import {archive as targetArchive} from './target/verify.mjs';
import './portable.js';

const source = fileURLToPath(new URL('./sweep.c', import.meta.url));
const {rules, last} = PulseSweep;
const usage = [
  'node tools/pulse-guard/check.mjs [--target host] [--rule 8|9|lease | --guard ./my-guard.h] [--junit NEW.xml]',
  'node tools/pulse-guard/check.mjs --export-c NEW.c [--rule 8|9|lease]',
  'node tools/pulse-guard/check.mjs --guard ./pulse-guard.c --confirm ./pulse.txt [--junit NEW.xml]',
  'node tools/pulse-guard/check.mjs --target qnx [--rule 8|9|lease | --review FILE.json] [--junit NEW.xml]'
].join('\n');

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
  return lines.map((line, i) => PulseSweep.row(line, i + 1, custom));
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

function recordedRun(values, pairs) {
  const boots = targetArchive();
  for (const boot of boots) matchRecordings(pairs, boot.rows);
  let key = values.rule ?? 'lease';
  if (values.review) {
    const s = lstatSync(values.review);
    if (!s.isFile() || s.size > 8192) throw Error('Expected a small JSON review.');
    const saved = PulseSweep.restore(boots, readFileSync(values.review, 'utf8'));
    const {rule, cpu, trial, gap} = saved.selection;
    key = rule;
    console.log('Review matches · ' + cpu + ' vCPU · trial ' + trial + ' · R' + (41 + gap) +
      ' · serial.log line ' + saved.line);
  }
  console.log('Recorded QNX 8.0.0 · QEMU x86_64 · 1 and 2 vCPUs · 100 trials per boot');
  console.log('R41 held through R1067 · 4 pause schedules · identity checks only');
  const selected = PulseSweep.report(boots, key);
  for (const rule of rules) {
    const early = Pairs.report(pairs, rule, null);
    const result = rule === key ? selected : PulseSweep.report(boots, rule);
    const losses = [...new Set(result.failed.map(t => t.name))];
    const label = {8: '8-bit', 9: '9-bit', lease: 'Ticket'}[rule];
    console.log(label.padEnd(7) + ' ' + (early.tests.length - early.failures.length) + '/' + early.tests.length +
      ' through R553 · ' + result.failedTrials + '/' + result.trials + ' trials failed' +
      (losses.length ? ' · ' + losses.join(', ') : ''));
  }
  if (values.junit) writeFileSync(values.junit, PulseSweep.junit(boots, key), {flag: 'wx', mode: 0o600});
  const blocked = selected.failed.length > 0;
  console.log((blocked ? 'BLOCK' : 'PASS') + ' · selected guard ' + key + ' · ' +
    selected.tests.length + ' distinct checks across both CPU configurations');
  return blocked ? 1 : 0;
}

function main() {
  const {values, tokens} = parseArgs({tokens: true, options: {
    rule: {type: 'string'}, guard: {type: 'string'}, junit: {type: 'string'}, help: {type: 'boolean'},
    target: {type: 'string'}, review: {type: 'string'}, confirm: {type:'string'}, 'export-c': {type:'string'}
  }});
  if (values.help) {
    console.log(usage + '\nOnly use --guard with your own trusted C code. The command compiles and runs it locally.');
    return 0;
  }
  const custom = values.guard !== undefined;
  const out = values['export-c'];
  const target = values.target ?? 'host';
  const key = custom ? 'custom' : (values.rule ?? 'lease');
  if ((custom && values.rule !== undefined) || (!custom && !rules.includes(key)) ||
      !['host', 'qnx'].includes(target) || (target === 'qnx' && custom) ||
      (values.confirm !== undefined && !custom) ||
      (out !== undefined && (custom || values.target !== undefined || values.junit !== undefined)) ||
      (values.review !== undefined && (target !== 'qnx' || values.rule !== undefined)) ||
      tokens.length !== Object.keys(values).length || Object.values(values).includes('')) throw Error(usage);
  if (out) {
    const rule = values.rule ?? '9';
    writeFileSync(out, PulseGuard.program(targetArchive(),rule), {flag: 'wx', mode: 0o600});
    console.log('Saved C11 test · 1,026 recorded inputs · rule ' + rule);
    return 0;
  }
  const boots = archive().slice(2);
  if (target === 'qnx') return recordedRun(values, boots);
  let returned;
  if (values.confirm) {
    const info = lstatSync(values.confirm);
    if (!info.isFile() || info.size > PulseGuard.limit) throw Error('Choose pulse.txt up to 32 KiB.');
    returned = PulseGuard.inspect(targetArchive(),readFileSync(values.confirm,'utf8'));
  }
  const sweep = decode(capture(values.guard), custom);
  const matched = matchRecordings(boots, sweep);
  if (returned) {
    for (const r of returned.rows) {
      const live = sweep[r.gap-1].decisions.custom;
      if (r.stale !== live.stale || r.valid !== live.valid)
        throw Error('Host rerun differs from the file at R'+(41+r.gap));
    }
    console.log('All 2,052 returned decisions match a fresh two-process host run.');
  }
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
