import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { zip } from './archive.mjs';
import { readSmall } from './files.mjs';
import { home, inputs, patches, pins, read, runnerFiles, samples, sha, variants, verify }
  from '../twins/bench/i2c/matrix.mjs';

import { recordedGuest } from '../twins/bench/i2c/recording.mjs';
import { contract } from '../twins/bench/i2c/keep.mjs';
import { reviewReturn } from '../twins/bench/i2c/review-return.mjs';

const exec = promisify(execFile);

// Only repository fixtures can be run or exported. No caller-supplied code or paths.
export function patchKit(){return zip(patchFiles())}
export function patchFiles() {
  const { sources } = inputs();
  recordedGuest();
  reviewReturn(JSON.parse(read('rehearsal.json')),contract());
  const files = { LICENSE: readSmall(join(home, '../../../LICENSE')) };
  for (const name of [...runnerFiles,'host.txt','recording.mjs','keep.mjs','review-return.mjs','qnx.txt',
    'qnx-build.sha256','qnx-observe.sh','rehearsal.json','README.md','Apache-2.0.txt','compare.mjs','contract.c'])
    files[name] = read(name);
  for (const [file,text] of Object.entries(sources)) files['sources/' + file] = text;
  files.SHA256SUMS = Object.keys(files).sort().map(name => sha(files[name]) + '  ' + name + '\n').join('');
  return files;
}

export function patchReport(log = read('host.txt'), local = true) {
  const host = verify(log);
  let guest = recordedGuest(), guestError = false;
  if (local) try {
    const { block, token } = JSON.parse(readSmall(join(home, '../../../.hub-local/i2c/latest.json')));
    guest = { ...verify(block, 'qnx', token), provenance:'local', receipt:sha(block) };
  } catch (error) {
    guestError = error.code !== 'ENOENT';
  }
  const refs = {};
  for (const [file, {raw}] of Object.entries(pins)) {
    const [owner, repo, rev, ...path] = raw.split('/');
    refs[file] = 'https://github.com/' + [owner,repo,'blob',rev,...path].join('/');
  }
  const rehearsal=JSON.parse(read('rehearsal.json')), testID=contract();
  reviewReturn(rehearsal,testID);
  return { host, guest, guestError, samples, variants, refs, rehearsal, testID,
    edits: patches.map(name => ({ name, diff:read(name) })) };
}

let active = false;
export async function repeatPatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)
    throw Error('This fixed experiment accepts no parameters.');
  if (active) throw Error('A patch check is already running.');
  active = true;
  try {
    const { stdout } = await exec(process.execPath, [join(home,'run.mjs')], {
      cwd: home, timeout: 130000, maxBuffer: 256 * 1024, encoding:'utf8',
    });
    return patchReport(stdout);
  } catch {
    throw Error('Run failed. Check Git, cc and the pinned sources with node twins/bench/i2c/run.mjs.');
  } finally {
    active = false;
  }
}
