// Read the archived bytes without starting a guest, contacting a remote or staging a checkout.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {samples} from '../../twins/bench/i2c/matrix.mjs';

const base = new URL('../../twins/bench/i2c/recovery/', import.meta.url);
const pins = {
  'records.json':'0b23a74f24f0d38c6be59f3fd3e8f21dab7367eb38f2c89e002189a4ea87e71c',
  'evidence/two.json':'a79958574cef5a503a6bd9d128d5bf256f4e9c864abe9bd910219dca2dad6023',
  'evidence/four.json':'ab2ff01e21c4ded770682f645484f27f288da0512453769e34feca14060cbe58'
};

// Only common executables. Later boots also observed kernel, CPU count and load.
function executables(manifest) {
  const subset = manifest.split('\n').filter(s => /^[0-9a-f]{64}  src\/bin\/hub-case(?:-bus|\d+)$/.test(s));
  if (new Set(subset.map(s => s.slice(66))).size !== 45) throw Error('Expected 44 clients and the service.');
  return subset.sort().join('\n');
}

export function readEvidence(read = name => readFileSync(new URL(name, base))) {
  function pinned(name, hashes = pins) {
    const bytes = read(name);
    if (createHash('sha256').update(bytes).digest('hex') !== hashes[name]) throw Error('Changed recording: ' + name);
    return bytes.toString('utf8');
  }
  const hashes = JSON.parse(pinned('records.json'));
  const apps = pinned('apps.txt', hashes);
  const binaries = executables(pinned('apps-build.sha256', hashes));
  const block = pinned('focused.txt', hashes);
  const schedule = block.split('\n')[0].split(' ')[2];
  const runs = [{name:'focused.txt', id:schedule, block}];
  if (executables(pinned('focused-build.sha256', hashes)) !== binaries) throw Error('Different focused executables.');
  for (const name of ['evidence/two.json','evidence/four.json']) {
    const {request, build, serial} = JSON.parse(pinned(name));
    if (request.schedule !== schedule || build.token !== request.token || build.id !== request.id ||
        executables(build.build) !== binaries) throw Error('Different schedule or executables in ' + name);
    const lines = serial.trimEnd().split('\n');
    if (lines[0] !== 'HUB-START ' + request.token + ' ' + request.id ||
        lines.at(-1) !== 'HUB-END ' + request.token) throw Error('Wrong guest boot in ' + name);
    // Keep the original app rows and envelope. Drop only pinned environment/load lines.
    runs.push({name, id:request.id, block:lines.filter(s => !/^(KERNEL|COMPILER|GUEST|LOAD) /.test(s)).join('\n')});
  }
  return {apps, sha256:hashes['apps.txt'], runs, samples:samples.map(({id,name}) => ({id,name}))};
}
