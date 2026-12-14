import {changes} from './judge.mjs';

// Only verified values and known relative filenames. No paths from the host or raw source.
// The comparison can be used as a private draft for a maintainer.
export function reviewText(model,results){
  const first=results[0],last=results.at(-1),pair=results.length===2;
  const diff=changes(first,last);
  const n=verdict=>diff.filter(d=>d.verdict===verdict).length;
  const evidence=r=>!r.ref?'No archived input match':r.agreement?'Matches build '+r.ref.bin:'Disagrees with build '+r.ref.bin;
  const status=r=>r.pass?'Pass':'Fail';
  const pending=last.apps.filter(a=>!a.ref).map(a=>a.name);
  const fileChanges=model.paths.filter((p,i)=>first.files[i]!==last.files[i]);
  const rows=['# I²C cleanup review','',
    (pair?first.passed+'/7 → ':'')+last.passed+'/7 clients passed.'+(pair?' '+n('Fixed')+' fixed. '+n('Regressed')+' regressed.':''),
    '',last.guest?'QNX 8 x86_64 guest observations with a virtual I²C service.':
      'Host test on '+last.label+' with simulated transfers. QNX comparisons use saved measurements. No new guest ran for these results.',
    '','A failed close must reach the application. The mutex must be available and the next probe must read byte 73.',
    '', '| Sample | Before | After | Change | QNX comparison for the last result |',
    '| --- | --- | --- | --- | --- |',
    ...diff.map(d=>'| '+[d.name,pair?status(d.before):'—',status(d.after),pair?d.verdict:'—',evidence(d.after)].join(' | ')+' |')];
  if(pair)rows.push('','## Changed files','',...(fileChanges.length?fileChanges.map(p=>'- '+p):['No input files changed.']));
  const issues=[];
  for(const a of last.apps){
    for(const r of a.results)for(const issue of r.issues)issues.push('- '+a.name+' · '+(r.fault?'failed close':'clean close')+' · '+issue);
    if(a.agreement===false)issues.push('- '+a.name+' · The archived QNX observation differs. Inspect both sets of counters.');
  }
  if(issues.length)rows.push('','## Unresolved findings','',...issues);
  if(pending.length)rows.push('','## New inputs','',pending.join(', ')+'. '+(last.guest?
    'Check the guest result against the local source.':'Run these inputs on QNX before relying on their target behavior.'));
  rows.push('','## Reproduce from the seven-sample kit','','Use the corresponding trusted checkout for each result. Keep the inputs local.',
    '','~~~sh','node checkout/check.mjs verify result.json my-checkout',
    last.guest?'node checkout/check.mjs qnx my-checkout new-run':'node checkout/check.mjs test my-checkout rerun.json --junit rerun.xml',
    '~~~','','These checks link observations to inputs. They cannot authenticate the operator or demonstrate hardware timing.');
  results.forEach((r,i)=>{
    rows.push('','## '+(pair?(i?'After':'Before'):'Result')+' · '+r.label,'','~~~text','Source SHA-256  '+r.source,
      'Harness SHA-256  '+model.basis,...model.paths.map((p,j)=>r.files[j]+'  '+p),'');
    for(const app of r.apps){
      rows.push(app.name+' · '+status(app)+' · '+evidence(app),...app.results.map(t=>t.raw));
      if(app.ref)rows.push('Archived binary SHA-256  '+app.ref.binary);
    }
    rows.push('~~~');
  });
  return rows.join('\n')+'\n';
}
