import {writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {read,sha,inputs} from '../matrix.mjs';
import {withTree,local} from '../selection/plan.mjs';

export const names=['Original','PR #3','PR #13','Both'];
export const modes=['Clean close','Service absent','Preclosed handle','Service exits'];
export const repeats=3;

export function versions() {
  const {sources:s}=inputs();
  const third=s['pr3.c'];
  const line='    return I2C_SUCCESS;\n}\n\n\nint smbus_read_byte(';
  if(third.split(line).length!==2)throw Error('PR #3 cleanup changed');
  const both=third.replace(line,line.replace('I2C_SUCCESS','status'));
  if(sha(both)!=='bc99d0c6e5101d54e2a43c0e2e887403e0f5f47d5de037bccfce14edc1ae7cf7')throw Error('Wrong combination');
  return [s['upstream.c'],third,withTree(1,(_,src)=>src['upstream.c']),both];
}

// Same private bus protocol as the application test, with a generation marker
// and a single final receipt to end the process after dispatching the reply.
function fixture() {
  let src=local('bus.c');
  for(const [before,after] of [
    ['uint32_t receipt[2];','uint32_t receipt[3];\nstatic int done, value;'],
    ['receipt[1] = transfers;', 'receipt[1] = transfers;\n    receipt[2] = value;\n    done = 1;'],
    [', 42, h.recv_len);',', value, h.recv_len);'],
    ['int main(void) {','int main(int argc, char **argv) {\n    if (argc != 2) return 2;\n    value = atoi(argv[1]);\n    if (value != 42 && value != 73) return 2;'],
    ['dispatch_handler(ctx);','dispatch_handler(ctx);\n        if (done) return 0;']
  ]) {
    if(src.split(before).length!==2)throw Error('Unexpected resource manager source');
    src=src.replace(before,after);
  }
  return src;
}

export function prepare(token) {
  if(!/^[0-9a-f]{32}$/.test(token))throw Error('Invalid boot ID');
  const libs=versions();
  const files={'image.sh':read('image.sh'),'bus.c':fixture(),'probe.c':read('recovery/probe.c'),
    'public/rpi_i2c.h':inputs().sources['rpi_i2c.h']};
  const compiler='qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall ';
  const build=['set -eu','mkdir -p bin',compiler+'bus.c -o bin/hub-case-bus'];
  for(const [i,source] of libs.entries()){
    files['v'+i+'/rpi_i2c.c']=source;
    build.push(compiler+'-I. -Ipublic -Iv'+i+' probe.c -o bin/hub-case'+i);
  }
  files['build.sh']=build.join('\n')+'\n';
  const id=sha(JSON.stringify(Object.entries(files).map(([k,v])=>[k,sha(v)])));
  const order=[];
  const run=['echo "HUB-START '+token+' '+id+'"','echo "$(uname -s) $(uname -r) $(uname -p)"',
    'take() {','  result=$("/system/bin/hub-case$2" "$3" 2>&1)','  rc=$?',
    '  echo "$1 $2 $3 $result $rc"','  if [ "$rc" -ne 0 ]; then exit 3; fi','}'];
  for(let rep=0;rep<repeats;rep++) for(let mode=0;mode<modes.length;mode++) for(let i=0;i<libs.length;i++){
    const variant=(i+rep+mode)%libs.length;
    order.push({rep,variant,mode});
    run.push('take '+rep+' '+variant+' '+mode);
  }
  run.push('echo "HUB-END '+token+'"');
  files['observe.sh']=run.join('\n')+'\n';
  const manifest=Object.keys(files).sort().map(k=>sha(files[k])+'  src/'+k+'\n').join('');
  return {files,token,order,id,manifest,digests:libs.map(sha)};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv.length!==3)throw Error('Supply a new directory for the guest input.');
  const stage=prepare(randomBytes(16).toString('hex')),out=resolve(process.argv[2]);
  mkdirSync(out,{mode:0o700});
  writeFileSync(join(out,'boot-id'),stage.token+'\n');
  for(const [name,data] of Object.entries(stage.files)){
    const path=join(out,'src',name);
    mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data);
  }
  writeFileSync(join(out,'inputs.sha256'),stage.manifest);
  console.log('Staged '+stage.order.length+' QNX process tests in '+out);
}
