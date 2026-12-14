// Both sides come from inspectReceipt, or from the bundled in-memory C adapter.
// Join by test input. A pass count never identifies the cases which passed.
import {insist} from './protocol.mjs';
import {caseName} from './review.mjs';

export function revisionDiff(left,right){
  insist(left.kind===right.kind&&['host','wasm'].includes(left.kind)&&left.all&&right.all,
    'Compare two complete LCD scans. A focused run only covers one write.');
  insist(left.host===right.host,'Use the same OS and CPU architecture for both host scans.');
  const before=left.rows,after=right.rows;
  insist(before.length===15590&&after.length===15590,'The full comparison requires both cleanup outcomes at every write.');
  const groups={regressed:[],fixed:[],failing:[],passing:[]};
  const slots=Array.from({length:7},()=>({regressed:0,fixed:0,failing:0,passing:0}));
  const positions={regressed:new Set(),fixed:new Set(),failing:new Set()};
  const changedFailures=[];
  for(let i=0;i<before.length;i++){
    const a=before[i],b=after[i];
    insist(a.at===(i>>1)&&a.end===(i&1)&&b.at===a.at&&b.end===a.end,'The scan schedules differ.');
    const k=a.why?(b.why?'failing':'fixed'):(b.why?'regressed':'passing');
    groups[k].push(i);
    slots[a.at?(a.at-1)%6+1:0][k]++;
    if(a.at&&positions[k])positions[k].add(a.at);
    if(k==='failing'&&a.raw!==b.raw)changedFailures.push(i);
  }
  const counts=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]));
  return {left,right,groups,slots,counts,changedFailures,positions:Object.fromEntries(Object.entries(positions).map(([k,v])=>[k,v.size])),
    beforePass:counts.passing+counts.regressed,afterPass:counts.passing+counts.fixed};
}
export function lcdNote(d){
  const {left,right,groups,counts:c}=d;
  const lines=['# LCD revision review','',left.host+' · simulated bus · '+(left.kind==='host'?'host C':'bundled C in WebAssembly'),
    '','| Revision | Source SHA-256 | Passing cases |','| --- | --- | ---: |',
    '| Before | '+left.source+' | '+d.beforePass+' / 15590 |','| After | '+right.source+' | '+d.afterPass+' / 15590 |','',
    'New failures **'+c.regressed+'** across '+d.positions.regressed+' write positions. Fixed **'+c.fixed+'** across '+d.positions.fixed+' write positions.',
    c.passing+' stayed green. '+c.failing+' still fail, including '+d.changedFailures.length+' with changed observations.',
    'The two controls are included in case counts and excluded from write positions.','',
    '| Input | New failures | Fixed | Still failing | Still passing |','| --- | ---: | ---: | ---: | ---: |',
    ...d.slots.map((s,i)=>'| '+(i?'Transfer '+i:'Controls')+' | '+[s.regressed,s.fixed,s.failing,s.passing].join(' | ')+' |'),
    '','The gate fails on any newly failing case. A clean candidate must also have zero remaining failures.'];
  for(const [k,label] of [['regressed','First new failure'],['fixed','First fix'],['failing','First remaining failure']]){
    if(!groups[k].length)continue;
    const i=groups[k][0],a=left.rows[i],b=right.rows[i];
    lines.push('','## '+label+' · '+caseName(a.at,a.end),'','Before · '+(a.why||'Pass'),'','After · '+(b.why||'Pass'),
      '','~~~text','Before '+a.raw,'After  '+b.raw,'~~~');
  }
  lines.push('','Columns are write, cleanup fault, calls, rejected index, byte, accepted count, checksum, cleanup count, cleanup status, calls after cleanup and exit. Host rows append first differing position and actual byte.',
    '','These observations do not establish physical timing, execution on QNX or the identity of a tester.','');
  return lines.join('\n');
}
export function lcdJUnit(d,strict=false){
  const keys=strict?['regressed','failing']:['regressed'];
  const bad=new Set(keys.flatMap(k=>d.groups[k]));
  const cases=d.right.rows.map((r,i)=>{
    const tag='<testcase classname="lcd.'+(r.at?'write':'control')+'" name="position-'+r.at+'-cleanup-'+r.end+'"';
    if(!bad.has(i))return tag+'/>';
    const reason=d.left.rows[i].why?'still failing':'regression';
    const escape=v=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    return tag+'><failure message="'+reason+'">'+escape(r.why+'\nBefore '+d.left.rows[i].raw+'\nAfter '+r.raw)+'</failure></testcase>';
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<testsuite name="LCD '+(strict?'all cases':'new failures only')+'" tests="'+cases.length+'" failures="'+bad.size+'" errors="0" skipped="0">',
    '<properties><property name="before" value="'+d.left.source+'"/><property name="after" value="'+d.right.source+'"/><property name="stillFailing" value="'+d.counts.failing+'"/></properties>',
    ...cases,'</testsuite>',''].join('\n');
}
