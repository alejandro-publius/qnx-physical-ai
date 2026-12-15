// Run only pinned upstream files with the listed local patches. No C paths,
// compiler commands, or code are ever read from a returned measurement.
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,statSync} from 'node:fs';
import {join,dirname,resolve,posix} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {revision,pins,verifySources} from './source.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const read=path=>readFileSync(join(here,path));
const hash=body=>createHash('sha256').update(body).digest('hex');
const digest=value=>hash(JSON.stringify(value));
function check(ok,reason){if(!ok)throw Error(reason)}

const single='../i2c/selection/library.patch',pair='../i2c/recovery/pair.patch';
const pwm='../i2c/wrapper.patch',caller='callers.patch';
const versions=[
  ['original','QNX sample',[]],
  ['pr13','PR #13',[single]],
  ['library','PR #3 + PR #13',[pair]],
  ['wrapper','Checked PWM API',[pair,pwm]],
  ['repaired','Checked MotorKit callers',[pair,pwm,caller]]
];
const clients=[['dc','DC motor'],['stepper','Stepper motor']];
const flags=['-std=c11','-O2','-ffp-contract=off','-Wall','-Werror=return-type','-pthread',
  '-I.','-Ishim','-Icommon/rpi_i2c/public','-Ipca9685-servo-controller/c/public','-Iadafruit-dc-stepper-hat/c/public'];
const helpers=['host.c','shim/hw/i2c.h'];
const artifacts=['source.mjs','check.mjs',...helpers,single,pair,pwm,caller];

function save(dir,file,body){
  const path=join(dir,file);
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  writeFileSync(path,body,{flag:'wx',mode:0o600});
}

// Keep the full PCA patch in the kit, but apply just the library and header.
// The third hunk changes the unrelated servo command, absent from this fixture.
function apply(dir,file){
  const includes=file===pwm?['--include=pca9685-servo-controller/c/lib/pca9685.c',
    '--include=pca9685-servo-controller/c/public/pca9685.h']:[];
  const env={PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dirname(dir),LC_ALL:'C'};
  for(const args of [['--check'],[]]){
    execFileSync('git',['apply','--whitespace=error',...includes,...args,'-'],
      {cwd:dir,input:read(file),env,timeout:5000,stdio:'pipe'});
  }
}

function buildRecord(observe){
  const sources=verifySources(),paths=Object.keys(sources).sort();
  const harness=digest([flags,artifacts.map(path=>[path,hash(read(path))])]);
  const tmp=mkdtempSync(join(tmpdir(),'hub-motor-'));
  try{
    const variants=versions.map(([id,label,patches])=>{
      const dir=join(tmp,id);
      for(const path of paths)save(dir,path,sources[path]);
      for(const file of helpers)save(dir,file,read(file));
      for(const patch of patches)apply(dir,patch);
      const inputs=digest(paths.map(path=>[path,hash(readFileSync(join(dir,path)))]));
      return {id,label,inputs,clients:clients.map(([kind,name],i)=>{
        const [clean,fault]=observe(dir,id,i);
        return {id:kind,name,clean,fault};
      })};
    });
    const data={schema:'hub.motorkit.host/1',source:revision,harness,variants};
    return {...data,digest:digest(data)};
  }finally{rmSync(tmp,{recursive:true,force:true})}
}

function compileAndRun(dir,id,index){
  const env={PATH:process.env.PATH,TMPDIR:dir,LC_ALL:'C'};
  const args=[...flags,'-DCLIENT='+(index+1),'-DORIGINAL='+Number(id==='original'||id==='pr13'),
    '-DCHECKED='+Number(id==='repaired'),'host.c','-lm','-o','trial'];
  execFileSync('cc',args,{cwd:dir,env,timeout:20000,stdio:'pipe'});
  return [0,1].map(fault=>{
    const trial=spawnSync('./trial',[String(fault)],{cwd:dir,env,timeout:5000,maxBuffer:131072});
    const line=trial.stderr?.toString('utf8')||'';
    check(!trial.error&&!trial.signal&&[0,1].includes(trial.status)&&/^MOTOR( -?\d+){6}\n$/.test(line),
      'Incomplete MotorKit observation for '+id+' / '+clients[index][0]+' / '+fault);
    const [transfers,closeError,cleanup,exit,cached,locked]=line.trimEnd().slice(6).split(' ').map(Number);
    check(trial.status===exit,'Return code differs from the process exit.');
    return {transfers,closeError,cleanup,exit,cached,locked,trace:hash(trial.stdout)};
  });
}

export function runMotorKit(){
  return buildRecord(compileAndRun);
}

export function verifyMotorKit(record=JSON.parse(read('host.json'))){
  // Rebuild all inputs and the test policy independently of the return file.
  const expected=buildRecord((_,id,i)=>[0,1].map(fault=>{
    const stuck=Number(fault&&(id==='original'||id==='pr13'));
    return {transfers:[79,1622][i],closeError:fault?9:0,cleanup:fault&&id!=='original'?-4:0,
      exit:Number(fault&&id==='repaired'),cached:stuck,locked:stuck,
      trace:[
        '78bd4fb442d99a02a529371c93ef76df22fb484db788fdc638e72ce34417e4c7',
        '9ff39f631f4015e6a0f14101bd2c2834830ce31c34b6da61d9a114efa346fbd6'
      ][i]};
  }));
  check(JSON.stringify(expected)===JSON.stringify(record),'MotorKit source, patches, harness or observations differ.');
  return record;
}

export function motorKitFiles(){
  verifyMotorKit();
  const files=['host.json','README.md','NOTICE.md','CHANGE.md','../i2c/Apache-2.0.txt',
    ...artifacts,...Object.values(pins).map(pin=>pin.file)];
  return {
    'LICENSE-Hub.txt':read('../../../LICENSE'),
    ...Object.fromEntries(files.map(path=>[posix.join('motorkit',path),read(path)]))
  };
}

function main(){
  const args=process.argv.slice(2);
  const json=args[0]==='--json';
  if(json)args.shift();
  const [option,file]=args;
  check(!args.length||(args.length===2&&['--verify','--record'].includes(option)),
    'Use node check.mjs [--json] [--verify HOST.json | --record NEW.json]');
  const record=runMotorKit();
  if(option==='--verify'){
    check(statSync(file).size<=32768,'Expected a small MotorKit report.');
    const saved=verifyMotorKit(JSON.parse(readFileSync(file)));
    check(record.digest===saved.digest,'The fresh host run differs from the saved observations.');
  }
  verifyMotorKit(record);
  if(option==='--record')writeFileSync(file,JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
  if(json){console.log(JSON.stringify(record,null,2));return}
  console.log('MotorKit · POSIX host · simulated I²C · private descriptor');
  for(const v of record.variants)for(const c of v.clients)
    console.log(v.label+' · '+c.name+' · '+c.clean.transfers+' transfers · clean exit '+c.clean.exit+
      ' · EBADF cleanup '+c.fault.cleanup+' · fault exit '+c.fault.exit+' · mutex '+(c.fault.locked?'locked':'available'));
  console.log('All normal and failed-close observations match the expected behavior. '+record.digest);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{main()}catch(error){console.error(error.message);process.exitCode=2}
}
