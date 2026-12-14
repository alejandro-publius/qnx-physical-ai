import {realpathSync} from 'node:fs';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
export const sha=s=>createHash('sha256').update(s).digest('hex');
export const load=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export function sources(){
  return Object.fromEntries(['trial.c','queue.h','candidate.h','image.sh'].map(k=>[k,load(k)]));
}
export function plan(key,reverse,token){
  if(!Number.isInteger(key)||key<2||key>999999||!/^[a-f0-9]{32}$/.test(token))throw Error('Expected a valid order ID and boot token');
  const files=sources();
  files['build.sh']='set -eu\nmkdir -p bin\nqcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall -Wextra -I. trial.c -o bin/hub-case-recovery\n';
  const body='echo "$(uname -s) $(uname -r) $(uname -p)"\n/system/bin/hub-case-recovery '+key+' '+(reverse?'reverse':'forward')+' 2>&1 || exit 3\n';
  const digest=sha(JSON.stringify([body,Object.keys(files).sort().map(name=>[name,sha(files[name])])]));
  files['observe.sh']='echo "HUB-START '+token+' '+digest+'"\n'+body+'echo "HUB-END '+token+'"\n';
  return {digest,key,reverse,token,files};
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv[2])throw Error('Supply a new folder for the QNX build.');
 const p=plan(Number(process.argv[3]||42),process.argv[4]==='reverse',randomBytes(16).toString('hex'));
 const out=resolve(process.argv[2]);
 mkdirSync(out,{mode:0o700});mkdirSync(join(out,'src'));
 writeFileSync(join(out,'boot-id'),p.token+'\n');
 for(const [n,s] of Object.entries(p.files))writeFileSync(join(out,'src',n),s);
 writeFileSync(join(out,'inputs.sha256'),Object.keys(p.files).sort().map(n=>sha(p.files[n])+'  src/'+n+'\n').join(''));
 console.log('Staged 255 trials for QNX 8 x86_64. Plan',p.digest);
}
