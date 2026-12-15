// Rehearse the recorded 35 → 37 or 35 → 61 review using this trusted release only.
// Never accept a path, run a downloaded command or apply a candidate to a checkout.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, isAbsolute, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {crc32} from 'node:zlib';
import {createReview} from '../tools/review-challenge/engine.mjs';
import {readEvidence} from '../tools/review-challenge/evidence.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const save = (path, bytes) => writeFileSync(path, bytes, {flag:'wx', mode:0o600});

// Only the stored, regular-file ZIP format produced by lib/archive.mjs and
// web/append.mjs. Read the verified in-memory snapshot, never reopen a path.
function extract(bytes, folder) {
  mkdirSync(folder, {mode:0o700});
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const index = bytes.readUInt32LE(end + 16);
  let local = 0, entry = index;
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
    assert.equal(bytes.readUInt32LE(entry), 0x02014b50);
    assert.equal(bytes.readUInt32LE(entry + 42), local);
    assert.equal(bytes.readUInt32LE(entry + 38) >>> 16, 0o100644);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    assert.equal(bytes.readUInt16LE(local + 8), 0);
    const size = bytes.readUInt32LE(local + 18), n = bytes.readUInt16LE(local + 26);
    assert.equal(size, bytes.readUInt32LE(local + 22));
    assert.ok(bytes.subarray(local + 4, local + 30).equals(bytes.subarray(entry + 6, entry + 32)));
    const name = bytes.subarray(local + 30, local + 30 + n);
    assert.ok(name.equals(bytes.subarray(entry + 46, entry + 46 + n)));
    const parts = name.toString('utf8').split('/');
    assert.ok(parts.every(p => /^\w[\w.+-]*$/.test(p)), 'Unsafe kit entry');
    const path = join(folder, ...parts);
    const body = bytes.subarray(local + 30 + n, local + 30 + n + size);
    assert.equal(crc32(body), bytes.readUInt32LE(local + 14));
    mkdirSync(dirname(path), {recursive:true});
    save(path, body);
    local += 30 + n + size;
    entry += 46 + n;
  }
  assert.equal(local, index);
  assert.equal(entry, end);
}

async function rehearse(work, rising) {
  const after = rising ? 61 : 37;
  const repair = rising ? 63 : 39;
  const baselineFailures = ['BH1750 light sensor', 'SHT3x sensor', 'PCA9685 controller'];
  const gained = rising ? baselineFailures : baselineFailures.slice(0, 1);
  const pending = rising ? [] : baselineFailures.slice(1);
  const proposedFailures = ['LCD 1602', ...pending];
  const home = join(work, 'home'), copy = join(work, 'recipient copy');
  mkdirSync(home);
  const env = {
    HOME:home, TMPDIR:work, LC_ALL:'C', GIT_CEILING_DIRECTORIES:work,
    GIT_CONFIG_NOSYSTEM:'1', GIT_ALLOW_PROTOCOL:'', GIT_TERMINAL_PROMPT:'0',
    PATH:(process.env.PATH || '/usr/bin:/bin').split(':').filter(isAbsolute).join(':')
  };
  function run(cwd, expected, ...args) {
    const {status, stdout, stderr, error} = spawnSync(process.execPath, args, {
      cwd, env, encoding:'utf8', timeout:120000
    });
    if (error) throw error;
    assert.equal(status, expected, args[0] + ' exited ' + status + ' · ' + stderr.trim());
    return expected === 2 ? stderr : stdout;
  }

  const {makeKit, kitSource} = await import('../tools/review-challenge/kit.mjs');
  const {name, blob} = makeKit(createReview(readEvidence()), kitSource(), {before:35, after});
  assert.equal(name, 'QNX-Review-35-' + after + '.zip');
  const zip = Buffer.from(await blob.arrayBuffer()), digest = sha(zip);
  const archive = join(work, name), edited = join(work, 'edited.zip');
  const changed = Buffer.from(zip);
  changed[Math.floor(zip.length / 2)] ^= 1;
  save(archive, zip);
  save(edited, changed);
  const verify = (exit, a, b, path) =>
    run(root, exit, 'tools/review-challenge/replay.mjs', a, b, '--verify-kit', path);
  const candidate = String(after);
  assert.match(verify(2, '35', candidate, edited), /Review ZIP differs/);
  assert.match(verify(2, candidate, '35', archive), /Review ZIP differs/);
  assert.ok(verify(0, '35', candidate, archive).includes('Verified whole ZIP · SHA-256 ' + digest));
  extract(zip, copy);

  const read = file => readFileSync(join(copy, file), 'utf8');
  const node = (exit, ...args) => run(copy, exit, ...args);
  const recheck = node(0, 'recheck.mjs');
  assert.deepEqual(recheck.split('\n').slice(1, 6), [
    'Set 35 (4/7) → set ' + after + ' (' + (7 - proposedFailures.length) + '/7)',
    'Lost · LCD 1602', 'Gained · ' + gained.join(', '),
    'Smallest repair · set ' + repair + ' · ' + (7 - pending.length) + '/7',
    'Remaining failures · ' + (pending.join(', ') || 'none')
  ]);

  // Set 33 contains just the two library edits. Starting there reproduces each
  // side of the original review without carrying over the other caller fix.
  node(0, 'recovery/pairs.mjs', '33', '35', 'baseline');
  node(0, 'recovery/pairs.mjs', '33', candidate, 'proposed');
  node(1, 'recovery/pairs.mjs', '35', candidate, 'comparison');
  assert.equal(read('comparison/preserve.patch'), read('preserve.patch'));
  assert.equal(read('comparison/review.md'), read('Review.md'));

  const log = read('recovery/apps.txt').split('\n');
  const lcd = new Map();
  function checkRows(set, apps, side, failures) {
    assert.equal(apps.length, 7);
    assert.deepEqual(apps.filter(a => !a[side].pass).map(a => a.name), failures);
    for (const [i, app] of apps.entries()) {
      const {bin, rows} = app[side];
      assert.deepEqual(rows.map(row => [row.cleanup, row.exit, row.next]),
        [[0,0,73], [-4, failures.includes(app.name) ? 0 : 1, 73]]);
      // Two header lines, then seven pairs of clean and failed-close observations per set.
      for (const [fault, row] of rows.entries()) {
        const line = 3 + 14 * set + 2 * i + fault;
        assert.equal(log[line - 1], [set, bin, fault, row.raw].join(' '));
        if (fault && app.name === 'LCD 1602')
          lcd.set(set, {set, line, cleanup:row.cleanup, exit:row.exit, next:row.next});
      }
    }
  }
  function strict(set, patch, failures, base) {
    const exit = failures.length ? 1 : 0, report = set + '.json';
    const output = node(exit, 'scripts/review-patch.mjs', patch, ...(base ? ['--base',base] : []),
      '--brief', '--strict', '--json', report);
    const r = JSON.parse(read(report));
    assert.equal(r.policy, 'strict');
    assert.equal(r.decision, exit ? 'block' : 'allow');
    assert.match(output, exit ? /^BLOCK /m : /^PASS /m);
    assert.deepEqual([r.after.known, r.after.read, r.after.passed], [7, 7, 7 - failures.length]);
    checkRows(set, r.apps, 'after', failures);
    if (set === after) {
      assert.equal(r.before.passed, 4);
      checkRows(35, r.apps, 'before', baselineFailures);
      assert.deepEqual(r.apps.filter(a => a.lost.length).map(a => a.name), ['LCD 1602']);
      assert.deepEqual(r.apps.filter(a => a.gained.length).map(a => a.name), gained);
    }
    if (set === 63) {
      const remaining = rising ? proposedFailures : pending;
      checkRows(rising ? after : 39, r.apps, 'before', remaining);
      assert.deepEqual(r.apps.filter(a => a.lost.length).map(a => a.name), []);
      assert.deepEqual(r.apps.filter(a => a.gained.length).map(a => a.name), remaining);
    }
    return {set, exit, passed:r.after.passed, failed:failures, patchSha256:sha(read(patch))};
  }
  const checks = [
    strict(after, 'proposed/preserve.patch', proposedFailures, 'baseline/preserve.patch'),
    strict(repair, 'preserve.patch', pending, rising ? 'proposed/preserve.patch' : undefined)
  ];
  if (pending.length) {
    node(0, 'recovery/pairs.mjs', '39', '63', 'complete');
    checks.push(strict(63, 'complete/preserve.patch', [], 'preserve.patch'));
  }
  return {target:log[1], evidence:'recorded QEMU guest with simulated I²C', zipSha256:digest,
    editedExit:2, wrongPairExit:2, comparison:{before:35, after, lost:'LCD 1602', gained:gained.join(', ')},
    strict:checks, ...(rising ? {lcd:[35, after, repair].map(set => lcd.get(set))} : {})};
}

try {
  const args = process.argv.slice(2);
  if (args.length !== new Set(args).size || args.some(arg => !['--json', '--rising'].includes(arg)))
    throw Error('Use node scripts/verify-handoff.mjs [--rising] [--json]');
  const rising = args.includes('--rising');
  const work = mkdtempSync(join(realpathSync(tmpdir()), 'hub handoff '));
  let result;
  try { result = await rehearse(work, rising); }
  finally { rmSync(work, {recursive:true, force:true}); }
  if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else {
    console.log('Offline rehearsal · ' + result.target + ' · ' + result.evidence);
    console.log('Identical ZIP verified. Edited ZIP and wrong pair rejected before extraction.');
    console.log(rising ? '35 → 61 · 4/7 → 6/7 · lost LCD 1602, gained three passes. Set 63 restores LCD 1602.' :
      '35 → 37 · both 4/7 · lost LCD 1602, gained BH1750. Set 39 keeps both.');
    console.log(result.strict.map(r => 'Set ' + r.set + ' · ' + r.passed + '/7 ' +
      (r.exit ? 'BLOCK' : 'PASS')).join('   '));
  }
} catch (error) {
  console.error('Handoff verification failed. ' + error.message);
  process.exitCode = 2;
}
