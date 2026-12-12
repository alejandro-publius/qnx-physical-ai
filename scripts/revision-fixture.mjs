// This demo creates a NEW local history. The history reader never writes to
// the repository it inspects. All six captures run the existing C consumer.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readStudy } from '../lib/revision-study.mjs';
import { readJSON, runReplay, verifyReplay } from '../replay/evidence.mjs';

const captures = [
  ['fixed', 'Keep the newest scoreboard update'],
  ['fixed', 'Repeat the reconnect check before the change'],
  ['legacy', 'Accept a packet from an earlier connection'],
  ['legacy', 'Reproduce the stale score on a second run'],
  ['fixed', 'Restore the generation check'],
  ['legacy', 'Reintroduce the outdated connection policy'],
];

async function fixture(repo) {
  mkdirSync(repo, { mode: 0o700 }); // Never reuse an existing directory.
  const env = {
    PATH: process.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Hub demo', GIT_COMMITTER_NAME: 'Hub demo',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  const git = (...args) => execFileSync('git', [
    '-C', repo, '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', ...args,
  ], { env, encoding: 'utf8', timeout: 8000, stdio: 'pipe' }).trim();
  git('init', '--quiet', '--template=', '--initial-branch=main', '--object-format=sha1');
  const scenario = readJSON(new URL('../replay/late-score.json', import.meta.url));
  const path = 'observations.json';
  let good;
  for (const [i, [mode, subject]] of captures.entries()) {
    const report = verifyReplay(await runReplay(scenario, 'scoreboard', mode, 'host'));
    if (report.passed !== (mode === 'fixed')) throw new Error('Unexpected C replay outcome.');
    const data = JSON.stringify({ scenario, actual: report.actual }, null, 2) + '\n';
    writeFileSync(join(repo, path), data, { mode: 0o600 });
    // Use synthetic dates to keep the Git object IDs identical on each host.
    env.GIT_AUTHOR_DATE = env.GIT_COMMITTER_DATE = `2026-12-01T12:0${i}:00+0000`;
    git('add', '--', path);
    git('commit', '--quiet', '--allow-empty', '-m', subject);
    if (!i) good = git('rev-parse', 'HEAD');
  }
  return readStudy({ repo, good, bad: 'HEAD', path });
}

try {
  if (process.argv.length !== 3 || !process.argv[2].trim()) {
    throw new Error('Usage: node scripts/revision-fixture.mjs <new-directory>');
  }
  console.log(JSON.stringify(await fixture(resolve(process.argv[2])), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
