// Relate the four recorded library probes to the seven unchanged sample callers.
// Each console is checked on disk. The reconstruction uses Git in temp folders.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {consoleRecord} from './check.mjs';
import {inputs,samples,sha} from '../../twins/bench/i2c/matrix.mjs';
import {fingerprint} from '../../twins/bench/i2c/selection/plan.mjs';
import {recorded} from '../../twins/bench/i2c/selection/verify.mjs';
import {rec} from '../../twins/bench/i2c/recovery/apps.mjs';
import {versions} from '../../twins/bench/i2c/recovery/stage.mjs';
import {restartEvidence} from '../../twins/bench/i2c/recovery/verify.mjs';
import {identity} from '../../twins/bench/i2c/recovery/binding.mjs';

// Git blob IDs for common/rpi_i2c/rpi_i2c.c at each public commit.
// Probe variant numbers and application edit masks use different encodings.
const revisions = [
  {mask:0, label:'Original', commit:identity.commit, blob:'649edff939997baffec5324f7068b7a55e2a32e5'},
  {mask:32, label:'PR #3', commit:'da92b8628e80d15c1716afc2cf945e75d8936316', blob:'45a5064cdfff5e9ad687b3b78d2d1e1b025b72bf'},
  {mask:1, label:'PR #13', commit:'8461cdf036aaba8b6d9c20709539ba4af7542e61', blob:'bc7e2614fe2741c94d1ef54f446a57e9bf77cd86'},
  {mask:33, label:'Both', commit:null, blob:'7ef6995fdab112931513b29f6f54f18311a9f03f'}
];

export function compareLibraries({probes,table,digests,names}) {
  const libs = versions(), {sources} = inputs();
  return revisions.map(({mask,label,commit,blob},variant) => {
    const src = libs[variant], set = table[mask];
    assert.equal(names[variant],label,'Unexpected probe label');
    assert.equal(set.mask,mask,'Unexpected sample mask');
    const git = createHash('sha1').update('blob '+Buffer.byteLength(src)+'\0'+src).digest('hex');
    assert.equal(git,blob,'Unexpected I²C file for '+label);
    assert.equal(sha(src),digests[variant],'Probe library differs');
    // Substitute the library alone. The fingerprint covers all seven callers and the wrapper.
    assert.equal(set.digest,fingerprint({...sources,'upstream.c':src}),'Unexpected caller or library edit');
    assert.deepEqual(set.rows.map(r=>r.id),samples.map(s=>s.id));
    const exits = probes.filter(p=>p.variant===variant && p.mode===3);
    assert.deepEqual(exits.map(p=>p.rep),[0,1,2],'Missing service-exit repeat');
    const {cleanup,cached,lock,retry,value,last} = exits[0];
    for (const p of exits) {
      assert.deepEqual([p.before,p.ce,p.cleanup,p.cached,p.lock,p.retry,p.value,p.last],
        [42,9,cleanup,cached,lock,retry,value,last],'Service-exit repeats differ');
    }
    const followUp = retry===99 ? null : value;
    for (const r of set.rows) {
      assert.deepEqual([r.normal,r.clean,r.controlRead],[0,0,73],'Clean control changed');
      assert.deepEqual([r.error,r.cached,r.lock,r.next],[cleanup,cached,lock,value],
        'Probe and application disagree for sample '+r.id);
    }
    const reporting = set.rows.filter(r=>r.failure===1).map(r=>r.id);
    assert.deepEqual(reporting,cleanup===-4 ? [1,5,6] : [],'Unexpected sample exit');
    return {label,mask,variant,commit,blob,sourceSha256:digests[variant],
      cleanup,cached,lock,followUp,reporting,probes:exits.map(p=>p.line),
      callers:set.rows.map((r,i)=>({id:r.id,sample:samples[i].name,clean:r.raw[0],fault:r.raw[1]}))};
  });
}

export function upstream() {
  const boots = [['probe','guest'],['sweep','apps'],['repeat','focused']]
    .map(([name,file])=>consoleRecord(name,rec(file+'.txt').trimEnd()));
  const evidence = restartEvidence(recorded().table);
  assert.equal(evidence.matching,45,'Different rerun binaries');
  return {target:identity.target,scope:'Recorded QEMU virtual I²C only. No new guest run or external review.',
    boots,rows:compareLibraries(evidence)};
}

export function describe({target,rows}) {
  return [
    'Recorded '+target+' · QEMU · virtual I²C · service exits before close',
    'Library     Revision  Mask  Cleanup  FD cached  Worker lock  Read  Exit 1',
    ...rows.map(r=>[r.label.padEnd(11),(r.commit?.slice(0,7)??'local').padEnd(9),
      String(r.mask).padStart(4),String(r.cleanup).padStart(8),(r.cached?'yes':'no').padStart(10),
      (r.lock?'busy':'free').padStart(12),String(r.followUp??'skip').padStart(5),
      (r.reporting.length+'/7').padStart(7)].join(' ')),
    'Three service-exit probes per revision. All 28 clean sample controls exit 0.',
    'Only the three PCF8591 samples exit 1 when cleanup returns -4.',
    'A second thread tries the mutex. The harness reads from the replacement',
    'only with a free lock and cleared descriptor. Skips are unmeasured.',
    'No caller edits, SPI, physical board or new guest run.'
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length!==1 || args[0]!=='--json'))
      throw Error('Use node tools/guest-proof/upstream.mjs [--json]');
    const result = upstream();
    console.log(args.length ? JSON.stringify(result,null,2) : describe(result));
  } catch (error) {
    console.error('I²C comparison failed. '+error.message);
    process.exitCode = 2;
  }
}
