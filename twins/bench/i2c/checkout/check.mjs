import {writeFileSync,readFileSync,statSync} from 'node:fs';
import {reviewText} from './report.mjs';
import {join} from 'node:path';
import {sha} from '../matrix.mjs';
import {seed,host,checkoutModel,readSource,fileHashes} from './suite.mjs';
import {stage,seal,collect,boot} from './native.mjs';
import {inspectCheckout,changes,requireCheck} from './judge.mjs';

const help=[
  'Run from the I2C kit directory with Node.js 22.14+.',
  'node checkout/check.mjs init original|library|fixed NEW_DIR',
  'node checkout/check.mjs test TRUSTED_CHECKOUT [NEW.json] [--junit NEW.xml]',
  'node checkout/check.mjs verify RECORD.json [CHECKOUT]',
  'node checkout/check.mjs compare BEFORE.json AFTER.json [--report NEW.md]',
  'node checkout/check.mjs stage TRUSTED_CHECKOUT NEW_DIR',
  'node checkout/check.mjs qnx TRUSTED_CHECKOUT NEW_DIR',
  'node checkout/check.mjs collect STAGE_DIR'
].join('\n');
const write=(file,body)=>writeFileSync(file,body,{flag:'wx',mode:0o600});
const xml=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function junit(result){
  let failed=0;
  const rows=result.apps.flatMap(a=>a.results.map(r=>{
    const why=[...r.issues];
    if(a.ref && a.ref.rows[r.fault]!==r.raw)why.push('Recorded guest disagrees');
    if(why.length)failed++;
    return '<testcase classname="hub.checkout" name="'+xml(a.name)+' / '+(r.fault?'cleanup error':'clean close')+'">'+
      (why.length?'<failure message="'+xml(why.join(', '))+'"/>':'')+'<system-out>'+xml(r.raw)+'</system-out></testcase>';
  }));
  return '<testsuite name="QNX Hub '+xml(result.label)+'" tests="14" failures="'+failed+'">\n'+rows.join('\n')+'\n</testsuite>\n';
}
function show(result){
  console.log(result.label+' · '+result.passed+'/7 passed · '+result.source.slice(0,12));
  for(const app of result.apps){
    const issues=app.results.flatMap(r=>r.issues);
    const ref=app.ref?(app.agreement?'matches QNX recording':'QNX recording differs'):'no matching QNX recording';
    console.log((app.pass?'PASS  ':'FAIL  ')+app.name+' · '+ref+(issues.length?' · '+issues.join(', '):''));
  }
  if(!result.guest)console.log('Host test. '+result.known+'/7 builds match archived QNX inputs. No new guest execution.');
  if(result.passed!==7)process.exitCode=1;
}
async function main(){
  const [action,...args]=process.argv.slice(2);
  if(!action||action==='--help')return console.log(help);
  const [a,b]=args;
  if(action==='init'&&args.length===2){seed(a,b);return}
  const model=checkoutModel();
  const validate=p=>inspectCheckout(p,model,sha);
  async function load(path){
    requireCheck(statSync(path).size<=32768,'A single suite result must be under 32 KiB.');
    return validate(JSON.parse(readFileSync(path,'utf8')));
  }
  if(action==='compare'&&(args.length===2||(args.length===4&&args[2]==='--report'))){
    const before=await load(a),after=await load(b);
    const diff=changes(before,after);
    if(args.length===4)write(args[3],reviewText(model,[before,after]));
    console.log(before.label+' · '+before.passed+'/7 → '+after.passed+'/7');
    for(const d of diff)console.log(d.verdict.padEnd(10)+d.name+(d.changed?' · changed inputs':''));
    console.log(diff.filter(d=>d.verdict==='Fixed').length+' fixed, '+diff.filter(d=>d.verdict==='Regressed').length+' regressed.');
    if(after.passed!==7)process.exitCode=1;
    return;
  }
  if(action==='verify'&&[1,2].includes(args.length)){
    const result=await load(a);
    if(b)requireCheck(JSON.stringify(result.files)===JSON.stringify(fileHashes(readSource(b))),'Different checkout. File hashes do not match.');
    console.log('Saved observations'+(b?' · matching source':' · source not supplied')+'.');
    return show(result);
  }
  if(action==='test'&&a){
    let junitFile;
    if(args.length>=3 && args.at(-2)==='--junit'){junitFile=args.pop();args.pop()}
    requireCheck([1,2].includes(args.length),help);
    const record=host(readSource(a),model),result=await validate(record);
    if(args[1])write(args[1],JSON.stringify(record)+'\n');
    if(junitFile)write(junitFile,junit(result));
    return show(result);
  }
  if(action==='seal'&&args.length===1){await seal(a,model);return}
  if(['stage','qnx'].includes(action)&&args.length===2){
    stage(readSource(a),b,model);
    console.log('Staged 7 clients and 2 LCD controls for QNX 8 x86_64. No outcome yet.');
    if(action==='stage')return;
    boot(b);
  }else if(action!=='collect'||args.length!==1)throw Error(help);
  const dir=action==='collect'?a:b;
  const record=await collect(dir,model);
  write(join(dir,'result.json'),JSON.stringify(record)+'\n');
  show(await validate(record));
}
main().catch(e=>{console.error(e.code==='EEXIST'?'Output already exists. Use a new directory or filename.':e.message);process.exitCode=2});
