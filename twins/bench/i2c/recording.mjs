// A filtered recording is portable. Original disk and executable hashes are
// provenance from the build, not claims that binaries are in this repository.
import {read, sha, verify} from './matrix.mjs';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function recordedGuest() {
  const block=read('qnx.txt'), manifest=read('qnx-build.sha256');
  if(sha(block)!=='2278087b2818a93bea487f0fc1a9d6941d0ead80c1cdb1e1aafb7b8c741f89ed'
    ||sha(manifest)!=='4c7a4fbaf1dcce4be8886b95de6e36b7861f0a85725c27ce9a678415e97b1f45')
    throw Error('The released guest recording or build manifest changed.');
  const script=read('qnx-observe.sh'), token=block.split(' ')[1];
  if(!manifest.split('\n').includes(sha(script)+'  src/observe.sh') ||
     !script.includes(block.split('\n')[0]) || !script.includes('HUB-END '+token))
    throw Error('The observation script and guest return differ.');
  const guest=verify(block,'qnx',token);
  if(!isDeepStrictEqual(guest.rows,verify(read('host.txt')).rows))
    throw Error('Recorded host and guest results differ.');
  return {...guest, provenance:'included', receipt:sha(block)};
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const run=recordedGuest();
  console.log(run.platform+' | '+run.rows.length+' rows match the host, including 84 clean controls.');
  for(const variant of ['pr3','library','direct','checked']){
    const rows=run.rows.filter(r=>r.mode==='os' && r.close==='failed' && r.variant===variant);
    console.log(variant.padEnd(10),rows.filter(r=>r.result==='reported').length+'/'+rows.length,'reported the forced close error');
  }
}
