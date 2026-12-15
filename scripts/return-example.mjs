// A local exercise for the patch reviewer. No patch, source or report is
// accepted as input. Only the bundled, pinned practice change is compiled.
import {lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {keys,file,fingerprint} from '../twins/bench/i2c/selection/plan.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';
import {checkoutModel,host} from '../twins/bench/i2c/checkout/suite.mjs';
import {inspectCheckout} from '../twins/bench/i2c/checkout/judge.mjs';

export function returnExamplePatch(){
  // Only the first occurrence, in the LCD caller, changes.
  return diff(63).replace('+    if (smbus_cleanup(BUS)) return 1;',
    '+    if (smbus_cleanup(BUS) != I2C_SUCCESS) return 1;');
}

async function run(args){
  const [out]=args;
  if(args.length!==1||!out||out.startsWith('-'))throw Error('Use node scripts/return-example.mjs NEW_DIR');
  if(lstatSync(out,{throwIfNoEntry:false}))throw Error('Choose a new output directory.');
  const {sources}=inputs(),patch=returnExamplePatch();
  const original=Object.fromEntries(keys.map(k=>[file(k),sources[k]]));
  const tree=applySampleDiff(original,patch);
  const candidate=Object.fromEntries(keys.map(k=>[k,tree[file(k)]]));
  // Check every monitored source byte before starting the compiler.
  const expected='b9f9995b5b297340e0dc75d67dc38101bf66bc81e586f97cb35a93435d1d64d8';
  if(fingerprint(candidate)!==expected)throw Error('The bundled example changed. No source was compiled.');
  const model=checkoutModel(),packet=host(candidate,model);
  const result=await inspectCheckout(packet,model,sha);
  if(result.guest||result.source!==expected||result.passed!==7||result.known!==6||
     result.disagreements||!result.apps.some(a=>a.id===2&&!a.ref))
    throw Error('The example did not reproduce the expected LCD comparison.');
  mkdirSync(out,{mode:0o700});
  const options={flag:'wx',mode:0o600};
  writeFileSync(join(out,'change.patch'),patch,options);
  writeFileSync(join(out,'result.json'),JSON.stringify(packet,null,2)+'\n',options);
  console.log('7/7 host programs passed · 6/7 match recorded QNX inputs.');
  console.log('LCD 1602 needs a QNX run. Open change.patch, then use Open test result for result.json.');
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  run(process.argv.slice(2)).catch(error=>{
    console.error(error.code||error.status!=null?'Could not run the exercise. Check the output folder, Git and C compiler.':error.message);
    process.exitCode=2;
  });
}
