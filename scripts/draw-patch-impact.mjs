// Rebuild the README figure from the exact source dependencies used by the
// reviewer. No network, browser, plotting library or QNX SDK is required.
import {readFileSync,writeFileSync} from 'node:fs';
import {sha} from '../twins/bench/i2c/matrix.mjs';
import {keys,file} from '../twins/bench/i2c/selection/plan.mjs';
import {identity} from '../twins/bench/i2c/recovery/binding.mjs';
import {withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';

const destination=new URL('../docs/patch-impact.svg',import.meta.url);
const args=process.argv.slice(2);
if(args.length>1||args.length&&args[0]!=='--check')throw Error('Use node scripts/draw-patch-impact.mjs [--check]');

const model=checkoutModel();
const revisions=[
  [0,'Original · '+identity.commit.slice(0,7)],
  [1,'PR #13 · Return status'],
  [32,'PR #3 · I²C recovery only'],
  [33,'Both library changes'],
  [63,'Both + four caller repairs']
];
const sources=mask=>withRevision(mask,(_,src)=>Object.fromEntries(keys.map(k=>[file(k),src[k]])));
const original=sources(0),total=model.apps.length;
const rows=[];
for(const [mask,label] of revisions){
  const result=await assessImpact(model,original,mask?sources(mask):original,sha);
  if(result.unknown||result.after.known!==total)throw Error('Missing QNX evidence for '+label);
  const programs=result.apps.map(a=>a.after);
  if(programs.some(p=>p.pass!==(p.report&&p.read)))throw Error('Unexpected extra failure for '+label);
  rows.push({label,programs});
}

const navy='#102944',cobalt='#2454d8',teal='#047665',muted='#435c73';
const columns=[
  ['report','Reports error',cobalt],
  ['read','Reads again',teal],
  ['pass','Passes both',navy]
];
const count=(row,key)=>row.programs.filter(p=>p[key]).length;
const pair=rows[3];
const heading='A successful retry can hide a failed close';
const subtitle='With both library changes, '+count(pair,'read')+' of '+total+' clients can read again. Only '+count(pair,'report')+' exit with an error.';
const context='Recorded '+model.target+' guest · QEMU · Virtual I²C';
const note='Each block represents one client. Both checks include a clean close as a control.';
const describe=rows.map(row=>row.label+' — '+columns.map(([key,label])=>
  label+' '+count(row,key)+' of '+total).join(', ')+'.').join(' ');
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const lines=[
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 516" width="900" height="516" role="img" aria-labelledby="title description" lang="en">',
  '<title id="title">'+heading+'</title>',
  '<desc id="description">'+escape([context+'.',describe,note,'Clients from left to right are '+model.apps.map(a=>a.name).join(', ')+'.'].join(' '))+'</desc>',
  '<rect x="1" y="1" width="898" height="514" rx="18" fill="#fff" stroke="#d4deea" stroke-width="2"/>',
  '<g aria-hidden="true" font-family="Arial, Helvetica, sans-serif" fill="'+navy+'">'
];
function text(x,y,label,size,weight=400,color=navy,extra=''){
  lines.push('<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+color+'"'+extra+'>'+escape(label)+'</text>');
}
const divider=y=>lines.push('<path d="M30 '+y+'H870" stroke="#dce5ee"/>');
text(32,39,'QNX HUB  /  PATCH REVIEW',14,700,cobalt,' letter-spacing="1.5"');
text(868,39,context,15,400,muted,' text-anchor="end"');
text(31,85,heading,35,700,navy,' letter-spacing="-.75"');
text(32,118,subtitle,18,400,muted);
lines.push('<rect x="22" y="145" width="856" height="44" rx="7" fill="#f0f4f9"/>');
text(34,173,'Source revision',17,700);
const columnX=i=>310+i*192;
columns.forEach(([,label,color],i)=>text(columnX(i),173,label,17,700,color));

rows.forEach((row,i)=>{
  const y=217+i*54;
  const final=i===rows.length-1;
  if(final)lines.push('<rect x="22" y="'+(y-27)+'" width="856" height="54" rx="8" fill="#e4f6f0"/>');
  else if(i)divider(y-27);
  text(34,y+6,row.label,18,final?700:400);
  columns.forEach(([key,,color],j)=>{
    const x=columnX(j);
    const step=119/total;
    const marks=row.programs.map((program,k)=>{
      const fill=program[key]?color:'#e0e7f0';
      return '<rect x="'+(x+k*step)+'" y="'+(y-11)+'" width="'+(step-3)+'" height="22" rx="3" fill="'+fill+'"/>';
    });
    lines.push('<g>'+marks.join('')+'</g>');
    text(x+129,y+7,count(row,key)+'/'+total,20,700,color);
  });
});
text(32,492,note,16,400,muted);
lines.push('</g>','</svg>','');
const svg=lines.join('\n');
if(args[0]==='--check'){
  if(readFileSync(destination,'utf8')!==svg)throw Error('Stale chart. Run node scripts/draw-patch-impact.mjs');
}else writeFileSync(destination,svg);
console.log((args.length?'Verified':'Built')+' docs/patch-impact.svg · '+rows.length+' revisions · '+total+' clients');
