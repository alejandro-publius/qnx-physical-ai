// Prepare a clean set of inputs for qcc. No SDK or QNX image is bundled.
import {writeFileSync,mkdirSync,readFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {randomBytes} from 'node:crypto';
import {read,sha} from '../matrix.mjs';
import {local,trees} from './plan.mjs';
import {fileURLToPath} from 'node:url';
export function prepare(token) {
  if(!/^[0-9a-f]{32}$/.test(token))throw Error('Expected boot identifier');
  const {builds,sets}=trees();
  const files={'image.sh':read('image.sh'),'bus.c':local('bus.c'),'client.c':local('client.c')};
  const build=['set -eu','mkdir -p bin','qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall bus.c -o bin/hub-case-bus'];
  for(const [i,b] of builds.entries()){
    for(const [key,data] of Object.entries(b.files))files['c'+i+'/'+key]=data;
    build.push('qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall -DCLIENT='+b.id+' -Ic'+i+' -Ic'+i+'/public client.c -o bin/hub-case'+i);
  }
  files['build.sh']=build.join('\n')+'\n';
  const ids=sha(JSON.stringify([sets,builds.map(b=>b.key),Object.entries(files).map(([file,x])=>[file,sha(x)])]));
  const run=[
    'echo "HUB-START '+token+' '+ids+'"',
    'echo "$(uname -s) $(uname -r) $(uname -p)"',
    '/system/bin/hub-case-bus &',
    'bus_pid=$!',
    'sleep 1',
    'take() {',
    '  val=$("/system/bin/hub-case$2" "$3" 2>&1 >/dev/null)',
    '  rc=$?',
    '  echo "$1 $2 $3 $val $rc"',
    '  if [ "$rc" -gt 1 ]; then exit 3; fi',
    '}',
    'trap \'kill "$bus_pid" 2>/dev/null || true\' EXIT'
  ];
  for(const s of sets) for(const j of s.binaries) for(const mode of [0,1])run.push('take '+s.mask+' '+j+' '+mode);
  run.push('echo "HUB-END '+token+'"');
  files['observe.sh']=run.join('\n')+'\n';
  const manifest=Object.keys(files).sort().map(k=>sha(files[k])+'  src/'+k+'\n').join('');
  return {files,sets,ids,manifest,builds:builds.length};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.length!==3)throw Error('Supply a new output folder.');
  const out=resolve(process.argv[2]);mkdirSync(out,{mode:0o700});
  const token=randomBytes(16).toString('hex');
  const {files,manifest,builds}=prepare(token);
  writeFileSync(join(out,'boot-id'),token+'\n');
  for(const [name,data] of Object.entries(files)){
    const path=join(out,'src',name);
    mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data);
  }
  writeFileSync(join(out,'inputs.sha256'),manifest);
  console.log('Staged',builds,'QNX clients and one resource manager.');
}
