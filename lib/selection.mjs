import {zip} from './archive.mjs';
import {impactBundle} from './patch-impact.mjs';
import {patchFiles} from './patch.mjs';
import {contract} from '../twins/bench/i2c/keep.mjs';
import {samples,sha} from '../twins/bench/i2c/matrix.mjs';
import {names,edits,local} from '../twins/bench/i2c/selection/plan.mjs';
import {recorded} from '../twins/bench/i2c/selection/verify.mjs';

import {restartEvidence} from '../twins/bench/i2c/recovery/verify.mjs';
import {readFileSync} from 'node:fs';
import {pins} from '../twins/bench/i2c/matrix.mjs';
import {plans} from '../twins/bench/i2c/recovery/challenge.mjs';
import {smallest} from '../twins/bench/i2c/recovery/binding.mjs';
import {rec,diff} from '../twins/bench/i2c/recovery/apps.mjs';

export function selectionData(){
  const {table}=recorded();
  const files=patchFiles();
  delete files.SHA256SUMS;
  for(const name of ['selection.md','arm.sha256','build.sha256','bus.c','check.mjs','client.c','guest.txt',
    'host.json','inputs.sha256','library.patch','plan.mjs','solve.mjs','stage.mjs','sweep.mjs','verify.mjs'])
    files['selection/'+name]=local(name);
  const recovery={...restartEvidence(table),retry:rec('retry.patch'),pair:rec('pair.patch')};
  for(const name of ['README.md','apps.mjs','stage.mjs','verify.mjs','focused.mjs','probe.c','application.c',
    'pair.patch','retry.patch','review.mjs','compare.mjs','pairs.mjs','challenge.mjs','binding.mjs','env.c','executables.sha256','evidence/two.json','evidence/four.json','mac-guest.sh','linux-guest.sh','records.json',...Object.keys(recovery.hashes)])
    files['recovery/'+name]=rec(name);
  for(const f of ['README.md','NOTICE.md','CMakeLists.txt','host.c','judge.mjs','report.mjs','suite.mjs','native.mjs','check.mjs','library.json','fixed.json','diff.mjs','impact.mjs','return.mjs','copies.mjs'])
    files['checkout/'+f]=readFileSync(new URL('../twins/bench/i2c/checkout/'+f,import.meta.url));
  for(const file of ['patch-ci.md','return-example.md'])
    files[file]=readFileSync(new URL('../docs/'+file,import.meta.url));
  for(const file of ['scripts/review-patch.mjs','scripts/return-example.mjs','scripts/check-copies.mjs','scripts/field-bench.mjs','scripts/field-qnx.mjs'])
    files[file]=readFileSync(new URL('../'+file,import.meta.url),'utf8').replaceAll('../twins/bench/i2c/','../').replaceAll('../twins/bench/field/','../field/');
  const protocol=readFileSync(new URL('../twins/bench/field/protocol.md',import.meta.url),'utf8');
  files['field/protocol.md']=protocol.replaceAll('](../i2c/','](../').replaceAll('](../../../docs/reuse.md)','](../reuse.md)')
    .replace('The [automated tests](../../../tests/field-bench.test.mjs)', 'The automated tests in the full repository')
    .replace('node --test tests/field-bench.test.mjs\n','');
  for(const file of ['judge.mjs','host.json','linux.json','qnx.json'])
    files['field/'+file]=readFileSync(new URL('../twins/bench/field/'+file,import.meta.url),'utf8').replaceAll('../i2c/checkout/','../checkout/');
  for(const name of ['reuse.json','reuse.md','copy-codelab.md']){
    files[name]=readFileSync(new URL('../docs/'+name,import.meta.url),'utf8')
      .replaceAll('](../twins/bench/i2c/','](')
      .replaceAll('](../twins/bench/field/','](field/')
      .replaceAll('git hash-object twins/bench/i2c/sources/','git hash-object sources/');
  }
  const guide=readFileSync(new URL('../docs/find-a-fix.md',import.meta.url),'utf8');
  files['find-a-fix.md']=guide;
  files['START.md']='For Compare, run node recovery/pairs.mjs --audit and see [the patch comparison](recovery/README.md).\n\nFor your own checkout, open [the seven-client guide](checkout/README.md). See [source credits](checkout/NOTICE.md).\n\nFor the service exit test (hub.samples.v1), open find-a-fix.md. For the host selection kit, continue below.\n\n'+local('selection.md').replaceAll('](../recovery/','](recovery/');
  files['START.md']='Run `node scripts/review-patch.mjs selection/library.patch` to review the status change in PR #13 against recorded QNX results. Add `--strict` to require every check to pass.\n\n'+files['START.md'];
  files['START.md']='# QNX Hub · Review a patch\n\n[Find and fix a copied driver](copy-codelab.md) in a five-file example. See [public source matches](reuse.md).\n\n[Try a new LCD edit](return-example.md) and bring a test result back to the reviewer. See [the command-line guide](patch-ci.md) for CI checks. Run `node scripts/check-copies.mjs DIRECTORY` to check a local folder without changing files.\n\n'+files['START.md'];
  files['START.md']=files['START.md'].replace('Review a patch\n\n','Review a patch\n\n'+
    'For the three downstream programs, run `node scripts/field-qnx.mjs verify` to compare all 18 outcomes on QNX, macOS and Linux. The test used a simulated bus. See [the test protocol](field/protocol.md).\n\n'+
    'If this kit contains handoff.json, run `node scripts/review-patch.mjs --recheck` from this folder. For a private change, append the path to your checkout or patch. You need Node.js 22.14+ and Git.\n\n'+
    'Hub checks the exact source, harness and any returned test. Exit 0 means all seven passed. Exit 1 means a failed check or missing QNX evidence. Exit 2 means the review could not be verified. See [the review guide](patch-ci.md).\n\n');
  const refs=samples.map(s=>{
    const raw=pins[s.id===8?'pca9685.c':s.file].raw;
    const [o,r,c,...path]=raw.split('/'),line=s.id===8?119:s.line;
    return {name:path.at(-1)+' L'+line,href:'https://github.com/'+[o,r,'blob',c,...path].join('/')+'#L'+line};
  });
  const patches={};
  samples.forEach((s,i)=>{const m=smallest(recovery.table,i);patches[m]=diff(m)});
  const archives=[2,4].map(cpu=>JSON.parse(rec('evidence/'+(cpu===2?'two':'four')+'.json')));
  const field={archives,reference:rec('executables.sha256'),plans:plans(recovery.table),patches,refs,guide,apps:rec('apps.txt')};
  files.SHA256SUMS=Object.keys(files).sort().map(name=>sha(files[name])+'  '+name+'\n').join('');
  const impact=impactBundle(recovery.table);
  return {model:{table,names,edits,contract:contract(),samples,recovery,field,impact},kit:zip(files)};
}
