// Compare two sample trees without compiling, checking out or running the proposal.
import {lstatSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {identity} from '../twins/bench/i2c/recovery/binding.mjs';
import {file,keys} from '../twins/bench/i2c/selection/plan.mjs';
import {checkoutModel,readSource} from '../twins/bench/i2c/checkout/suite.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';
import {bindPatchResult} from '../twins/bench/i2c/checkout/return.mjs';

const usage=[
  'node scripts/review-patch.mjs CANDIDATE [--base BASE [--base-result QNX.json]] [--result RECORD.json] [--json NEW.json] [--markdown NEW.md] [--strict] [--brief]',
  'node scripts/review-patch.mjs --recheck [PRIVATE_CANDIDATE]',
  'Recheck an extracted review kit under strict policy. Only supply a path for a private candidate.',
  'Each input is a sample checkout directory or a diff against '+identity.commit+'.',
  'Without --base the comparison starts at that commit. Output files must be new.',
  'Use --base-result for a trusted QNX run of BASE and --result for the candidate.',
  'Only a matching seven-of-seven QNX run can cover missing evidence on its own side.',
  'Exit 0 means no lost checks. Existing failures can remain unless --strict is set.',
  'Exit 1 blocks missing evidence, regressions and failing reruns.',
  'Exit 2 indicates invalid input, an unavailable report destination or a verification error.'
].join('\n');

function options(args){
  const [candidate,...rest]=args,opts={candidate};
  if(!candidate||candidate.startsWith('-'))throw Error(usage);
  for(let i=0;i<rest.length;i++){
    const arg=rest[i],key=arg==='--base-result'?'baseResult':arg.slice(2);
    if(!['--json','--markdown','--base','--base-result','--result','--strict','--brief'].includes(arg)||Object.hasOwn(opts,key))throw Error(usage);
    if(key==='strict'||key==='brief')opts[key]=true;
    else{
      const value=rest[++i];
      if(!value||value.startsWith('-'))throw Error(usage);
      opts[key]=value;
    }
  }
  if(opts.baseResult&&!opts.base)throw Error('--base-result requires an explicit --base patch or checkout.');
  return opts;
}
const byPath=src=>Object.fromEntries(keys.map(k=>[file(k),src[k]]));
function readInput(path,original,label){
  const info=lstatSync(path,{throwIfNoEntry:false});
  if(info?.isDirectory()){
    try{return byPath(readSource(path))}
    catch{throw Error(label+' needs all eleven sample files as regular, local UTF-8 files.')}
  }
  if(!info?.isFile()||!info.size||info.size>262144)
    throw Error(label+' must be a checkout directory or a nonempty regular patch file up to 256 KiB.');
  // Never print caller-supplied patch contents, headers or local paths in CI.
  try{
    const patch=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(path));
    return applySampleDiff(original,patch);
  }catch(error){
    const line=error.message.match(/^Patch line (\d+)\./);
    throw Error(label+' patch rejected'+(line?' at line '+line[1]:'')+'. Use an exact UTF-8 diff of supported files against '+identity.commit+'.');
  }
}

async function readResult(path,model,impact,baseline=false){
  const info=lstatSync(path,{throwIfNoEntry:false});
  if(!info?.isFile()||!info.size||info.size>32768)
    throw Error('Supply a nonempty, regular checkout result file up to 32 KiB.');
  // Keep only verified fields. Invalid JSON errors can otherwise echo input text.
  try{
    const packet=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path)));
    const checked=await bindPatchResult(model,impact,packet,sha);
    return {platform:checked.label,guest:checked.guest,passed:checked.passed,total:model.apps.length,
      ...(checked.guest?{guestRows:checked.apps.map(a=>({id:a.id,rows:a.results}))}:{}),
      source:checked.source,checksum:packet.digest,failed:checked.apps.filter(a=>!a.pass).map(a=>a.name)};
  }catch{
    const label=baseline?'Baseline rerun rejected.':'Rerun rejected.';
    throw Error(label+' Check the record checksum, source files, harness and agreement with recorded QNX observations.');
  }
}

function decide(impact,strict,result,baseResult){
  const reasons=[];
  const guestPassed=result?.guest&&result.passed===impact.apps.length;
  if(baseResult){
    if(baseResult.passed!==impact.apps.length)reasons.push('The baseline QNX run failed for '+baseResult.failed.join(', ')+'.');
    else{
      // Archive deltas skip unknown builds. A passing baseline run establishes
      // both checks for those programs too, even under the no-regression policy.
      const lost=impact.apps.filter(a=>!a.before.known&&a.after.pass===false).map(a=>a.name);
      if(lost.length)reasons.push('The change regresses '+lost.join(', ')+', previously verified by the baseline QNX run.');
    }
  }else if(impact.before.unknown)reasons.push('The baseline includes unverified programs. Supply a matching QNX run with --base-result.');
  if(impact.after.unknown&&!guestPassed)reasons.push('The candidate needs new QNX evidence.');
  if(impact.lost||impact.newFailures)reasons.push('The change loses previously passing checks.');
  if(result&&result.passed!==impact.apps.length)reasons.push('The returned rerun has failing programs.');
  if(strict&&!guestPassed&&impact.after.passed!==impact.apps.length)reasons.push('Strict mode requires every candidate program to pass.');
  return {schema:'hub.patch-review/1',pinned:identity.commit,policy:strict?'strict':'no-regression',
    decision:reasons.length?'block':'allow',reasons,...impact,...(baseResult?{baseResult}:{}),...(result?{result}:{})};
}

// The archive can describe only a fixed set of inputs. Never resolve a path
// from the manifest. Never take a decision or a pass count from review.md.
function openHandoff(args){
  if(args.length>2||args[1]?.startsWith('-'))throw Error(usage);
  let h;
  try{
    const stat=lstatSync('handoff.json');
    if(!stat.isFile()||stat.size>1024)throw Error();
    const raw=readFileSync('handoff.json','utf8');
    h=JSON.parse(raw);
    if(raw!==JSON.stringify(h)+'\n'||Object.keys(h).sort().join(' ')!=='base basis candidate kind record schema'||
      h.schema!=='hub.handoff/1'||!['original','proposal','private'].includes(h.kind)||
      ![h.base,h.basis,h.candidate,...(h.record===null?[]:[h.record])].every(
        s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)))throw Error();
  }catch{throw Error('Missing or invalid handoff.json. Run from a freshly extracted test kit.')}
  if(h.kind==='private'&&!args[1])throw Error('Private source was omitted. Supply the matching patch or checkout after --recheck.');
  if(h.kind!=='private'&&args[1])throw Error('This handoff already includes the candidate.');
  const exists=name=>!!lstatSync(name,{throwIfNoEntry:false});
  if(exists('proposal.patch')!==(h.kind==='proposal')||exists('returned.json')!==(h.record!==null))
    throw Error('Unexpected or missing proposal or test record. Extract the kit into an empty folder.');
  return {strict:true,brief:true,handoff:h,candidate:h.kind==='proposal'?'proposal.patch':args[1],
    result:h.record?'returned.json':null};
}

function brief(r){
  const {after:a,apps,result,baseResult}=r;
  const lines=['QNX Hub   /   '+r.policy+' review   /   '+a.source.slice(0,12),
    'QNX 8.0.0 x86_64   ·   QEMU   ·   recorded I²C service restart','',
    'Program                  Cleanup    Exit    Next read     Both'];
  for(const {id,name,after:b} of apps){
    const returned=!b.known&&result?.guestRows?.find(a=>a.id===id);
    if(!b.known&&!returned){lines.push(name.padEnd(25)+'Outside the QNX archive');continue}
    const rows=returned?returned.rows:b.rows;
    const fault=rows[1];
    lines.push(name.padEnd(25)+String(fault.cleanup).padStart(7)+String(fault.exit).padStart(8)+
      (fault.next?String(fault.next):'skipped').padStart(13)+(rows.every(r=>r.pass)?'pass':'fail').padStart(9)+(returned?'   *':''));
  }
  lines.push('','Archive    '+a.report+'/7 report the error    '+a.read+'/7 recover    '+a.passed+'/7 pass both');
  if(baseResult)lines.push('Baseline   QNX guest · '+baseResult.source.slice(0,12)+' · '+baseResult.passed+'/7 passed · '+r.before.known+'/7 in archive');
  if(result)lines.push('Returned   '+(result.guest?'QNX guest':'Host')+' · '+result.platform+' · '+result.passed+'/7 passed');
  const pending=apps.filter(v=>!v.after.known).map(v=>v.name);
  if(pending.length)lines.push((result?.guest&&result.passed===apps.length?'* Verified in returned QNX run    ':result?.guest?'* Returned QNX observations    ':'Missing QNX coverage    ')+pending.join(', '));
  lines.push('',r.decision==='block'?'BLOCK   '+r.reasons[0]:r.policy==='strict'?'PASS    All seven programs passed.':
    'ALLOW   No regression. '+(a.passed===7||result?.guest?'All seven passed.':'Unresolved checks remain.'));
  return lines.join('\n')+'\n';
}

function markdown(r){
  const {apps,before,after,result,baseResult}=r,total=apps.length;
  const state=value=>value===null?'unknown':value?'yes':'no';
  const delta=(app,key)=>state(app.before[key])+' → '+state(app.after[key]);
  const row=app=>{
    const {after,before}=app;
    const build=after.known?'bin '+after.bin+' · '+after.binary.slice(0,12):'Outside archive';
    const status=!after.known?'Unknown in archive':!before.known?'Baseline unknown':
      app.lost.length||app.newFailure?'Regression':app.gained.length?'Improved':
      app.changed.length?'Same checks':'Unchanged';
    const name=([1,5,6].includes(app.id)?'PCF8591 · ':'')+app.name;
    return '| '+[name,delta(app,'report'),delta(app,'read'),status,build].join(' | ')+' |';
  };
  const headline=r.decision==='block'?'Blocked':after.passed===total?'All programs pass':
    result?.guest?'All programs pass in the returned QNX record':'No regression · unresolved checks remain';
  const baseline=baseResult?[
    '## Baseline QNX record','',
    baseResult.platform+' · **'+baseResult.passed+' of '+total+'** programs passed. This record applies only to the baseline. The archive counts stay unchanged.','',
    '~~~text','Source SHA-256        '+baseResult.source,'Record data SHA-256   '+baseResult.checksum,'~~~',''
  ]:[];
  const rerun=result?[
    '## Returned '+(result.guest?'QNX':'host')+' record','',
    result.platform+' · **'+result.passed+' of '+total+'** programs passed against the exact candidate inputs.',
    ...(result.failed.length?['Failing programs · '+result.failed.join(', ')+'.']:[]),
    result.guest?'A complete passing QNX record can cover a missing candidate build. The archive counts stay unchanged.':
      'Host results cannot supply missing QNX evidence or turn a blocked review into a pass.',
    'The checks bind the result to the source and harness. They do not authenticate the operator or machine.','',
    '~~~text','Source SHA-256        '+result.source,'Record data SHA-256   '+result.checksum,'~~~',''
  ]:[];
  return [
    '# QNX patch review · '+headline,'',
    r.target+' · QEMU · virtual I²C service · '+r.policy+' policy','',
    ...r.reasons.map(s=>'- '+s),...(r.reasons.length?['']:[]),
    ...baseline,...rerun,'## Archived QNX comparisons','',
    'Changed inputs affect **'+r.affected+' of '+total+'** programs. Exact QNX matches **'+before.known+' → '+after.known+
      '**. Programs passing all checks **'+before.passed+' → '+after.passed+'**.','',
    'Report a failed close **'+before.report+' → '+after.report+'**. Recover on the new service **'+before.read+' → '+after.read+'**.','',
    '| Program | Reports error | Recovers | Result | Candidate build · SHA-256 prefix |',
    '| --- | --- | --- | --- | --- |',...apps.map(row),'',
    'Reporting requires a clean control and an error exit after the failed close. Recovery requires a released mutex, a cleared descriptor and a follow-up read of 73. Unknowns are excluded from pass counts.','',
    '## Changed inputs','',...(r.changed.length?r.changed.map(path=>'- '+path):['No tracked source changed.']),'',
    '## Evidence','',
    'Only exact matches to recorded inputs inherit the guest observations. This review ran no candidate code or new guest and covers only the eleven monitored files.','',
    '~~~text','Pinned sample commit  '+r.pinned,'Baseline SHA-256      '+before.source,
    'Candidate SHA-256     '+after.source,'Harness SHA-256       '+r.basis,'~~~',''
  ].join('\n');
}

function saveReports(opts,report,body){
  const writes=[];
  for(const key of ['json','markdown']){
    if(!opts[key])continue;
    const path=join(realpathSync(dirname(opts[key])),basename(opts[key]));
    if(writes.some(item=>item.path===path)||lstatSync(path,{throwIfNoEntry:false}))
      throw Error('Use separate, new report files. Existing files are never replaced.');
    writes.push({path,content:key==='json'?JSON.stringify(report,null,2)+'\n':body});
  }
  for(const item of writes)writeFileSync(item.path,item.content,{flag:'wx',mode:0o600});
}

async function run(args){
  if(args.length===1&&args[0]==='--help'){console.log(usage);return}
  const opts=args[0]==='--recheck'?openHandoff(args):options(args),original=byPath(inputs().sources);
  const before=opts.base?readInput(opts.base,original,'Baseline'):original;
  const after=opts.handoff?.kind==='original'?original:readInput(opts.candidate,original,'Candidate');
  const model=checkoutModel(),impact=await assessImpact(model,before,after,sha);
  // Bind each record independently against all eleven files using the same
  // verifier. Neither side may inherit a record supplied for the other.
  let baseResult;
  if(opts.baseResult){
    const baseline=await assessImpact(model,original,before,sha);
    baseResult=await readResult(opts.baseResult,model,baseline,true);
    if(!baseResult.guest)throw Error('--base-result requires a QNX guest record. A host test cannot verify the baseline.');
  }
  const result=opts.result?await readResult(opts.result,model,impact):null;
  const h=opts.handoff;
  if(h&&(h.base!==impact.before.source||h.candidate!==impact.after.source||
    h.basis!==impact.basis||h.record!==(result?.checksum??null)))
    throw Error('The source, harness or returned test differs from the exported review.');
  const report=decide(impact,!!opts.strict,result,baseResult);
  const body=markdown(report);
  saveReports(opts,report,body);
  process.stdout.write(opts.brief?brief(report):body);
  if(report.decision==='block')process.exitCode=1;
}
run(process.argv.slice(2)).catch(error=>{
  console.error(error.code?'Could not read an input or write a new report. Check file permissions and directories.':error.message);
  process.exitCode=2;
});
