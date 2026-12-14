// One local command. A new checkout and all results stay inside a fresh output directory.
// Only the optional qnx mode invokes the preconfigured guest runner.
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sensorBundle} from '../lib/climate.mjs';
import {validateStage} from '../twins/bench/i2c/checkout/native.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),kit=join(root,'twins/bench/i2c');
const checkout=(...args)=>execFileSync(process.execPath,['checkout/check.mjs',...args],{cwd:kit,stdio:'inherit'});
const sensor=(...args)=>execFileSync(process.execPath,['climate/check.mjs',...args],{cwd:root,stdio:'inherit'});
function main(){
  const [mode,dir,...extra]=process.argv.slice(2);
  if(!['host','stage','qnx'].includes(mode)||!dir||extra.length)throw Error('Use node scripts/check-sensor-stack.mjs host|stage|qnx NEW_DIR');
  const out=resolve(dir),src=join(out,'samples'),source=join(src,'temp-humidity-sht3x/c/src/temp-humidity-sht3x.c');
  const patch=join(root,'climate/all-seven.patch'),scan=join(out,'repair.json.gz'),result=join(out,'stack.json');
  sensorBundle();
  mkdirSync(out,{mode:0o700});
  checkout('init','original',src);
  for(const args of [['--check'],[]]){
    execFileSync('git',['apply','--whitespace=error',...args,patch],{cwd:src,stdio:'inherit',env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:out}});
  }
  if(!readFileSync(source).equals(readFileSync(join(root,'climate/bounded.c'))))throw Error('Different sensor file in applied patch.');
  sensor('candidate',source,scan);
  sensor('recheck',source,scan);
  sensor('test',join(out,'host.json'));
  checkout('test',src,result,'--junit',join(out,'stack.xml'));
  checkout('verify',result,src);
  if(mode==='host')return;
  const target=join(out,'sensor-target'),restart=join(out,'seven-target');
  sensor('stage',target);
  checkout(mode,src,restart);
  validateStage(restart);
  if(mode==='qnx')checkout('verify',join(restart,'result.json'),src);
  console.log('Sensor fault suite staged separately. Use climate/README.md to build and collect on a QNX target.');
}
try{main()}catch(e){console.error(e.message);process.exitCode=e.status===1?1:2}
