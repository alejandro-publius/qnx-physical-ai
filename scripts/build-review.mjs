import {sensorBundle} from '../lib/climate.mjs';
import {playgroundData} from '../lib/playground.mjs';
import {gzipSync} from 'node:zlib';
import {contributionKit} from '../lib/contribution.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {writeLab} from '../lib/lcd.mjs';
import {recoveryBundle} from '../lib/continuity.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {queueBundle} from '../lib/queue.mjs';
import {selectionData} from '../lib/selection.mjs';
import {patchKit,patchReport} from '../lib/patch.mjs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=new URL('../',import.meta.url);
const get=file=>readFileSync(new URL(file,root),'utf8');
const b64=file=>Buffer.from(get(file)).toString('base64');
const hash=body=>"'sha256-"+createHash('sha256').update(body).digest('base64')+"'";
const script=file=>get(file).match(/<script>([\s\S]*?)<\/script>/)[1];
export function buildReview() {
  const selected=selectionData(), custom=contributionKit();
  // Store each offline kit once. Keep the uncompressed bytes intact for ZIP ranges.
  const packed=body=>{
    const raw=gzipSync(body,{level:9});raw[9]=255;
    return raw.toString('base64');
  };
  const embed=payload=>JSON.stringify(payload).replaceAll('<','\\u003c');
  const checkout='twins/bench/i2c/checkout/';
  const pair=['library','fixed'].map(k=>JSON.parse(get(checkout+k+'.json')));
  const inline=path=>get(path).replaceAll('export async function ','async function ').replaceAll('export function ','function ').replaceAll('export const ','const ');
  const selectionJS=[inline('twins/bench/i2c/recovery/binding.mjs'),inline('web/samples.mjs'),inline('twins/bench/i2c/recovery/review.mjs'),inline('twins/bench/i2c/selection/solve.mjs'),inline('web/append.mjs'),inline('web/finder.mjs'),
    "const selectedSampleModel=JSON.parse(new TextDecoder().decode(sampleData));const sampleKit=()=>sampleBytes;mountFinder(selectedSampleModel,sampleKit);mountSamples(selectedSampleModel,sampleKit);"].join('\n');
  const lab=writeLab();
  const lcdjs=['(()=>{',inline('lcd/stream.mjs'),inline('lcd/check.mjs').replace(/^import .*\n/,''),inline('web/lcd.mjs'),
    "mountWrites("+embed(lab.model)+",()=>lcdBytes);})();"].join('\n');
  const regressionJS=[
    'const reviewIO=(()=>{',
    'const {inspectCheckout, changes}=(()=>{',inline(checkout+'judge.mjs'),'return {inspectCheckout, changes};})();',
    ...['lcd/stream.mjs','contribute/protocol.mjs','contribute/review.mjs',checkout+'report.mjs','web/regression.mjs'].map(path=>inline(path).replace(/^import .*$/gm,'')),
    'return mountRegression('+[custom.model,checkoutModel(),pair].map(embed).join(',')+',customBytes,sampleKit);})();'
  ].join('\n');
  const playable=playgroundData(lab.model,custom.model);
  const playJS=[
    '(()=>{',
    ...['lcd/stream.mjs','contribute/protocol.mjs','contribute/review.mjs','playground/engine.mjs','playground/return.mjs','web/playground.mjs','contribute/delta.mjs','twins/bench/i2c/recovery/compare.mjs','web/compare.mjs'].map(path=>inline(path).replace(/^import .*$/gm,'')),
    'const clients='+embed(playable.model)+',settings='+embed(custom.model)+';',
    'mountPlayground(clients,async()=>new TextDecoder().decode(await inflate('+embed(playable.compressed)+')),settings,customBytes);',
    'mountComparison(clients,settings,customBytes,reviewIO,selectedSampleModel,sampleKit);})();'
  ].join('\n');
  const {kit:sensorKit,...sensor}=sensorBundle();
  const sensorJS=[
    '(()=>{',
    ...['climate/model.mjs','climate/replay.mjs','climate/scan.mjs','web/sensor.mjs'].map(p=>inline(p).replace(/^import .*$/gm,'')),
    'mountSensor('+embed(sensor)+',sensorBytes);})();'
  ].join('\n');
  const rb=recoveryBundle();
  const rjs=['(()=>{',inline('continuity/review.mjs'),inline('web/restart.mjs'),
    "mountRestart("+JSON.stringify(rb.model).replaceAll('<','\\u003c')+",()=>bytes('"+rb.kit.toString('base64')+"'),()=>bytes('"+b64('QNX-Retry-Lab.html')+"'));})();"].join('\n');
  const q=queueBundle();
  const qjs=["(()=>{",inline('twins/bench/i2c/queue/judge.mjs'),inline('twins/bench/i2c/queue/gate-model.mjs'),inline('web/queue.mjs'),
    "mountQueue("+JSON.stringify(q.model).replaceAll('<','\\u003c')+",()=>bytes('"+q.kit.toString('base64')+"'));})();"].join('\n');
  const kit=packed(patchKit());
  // Never embed local returns from a user's checkout.
  const data=JSON.stringify(patchReport(undefined,false)).replaceAll('<','\\u003c');
  const ui=get('web/patch.mjs').replace(/^import .*\n/,'').replace(/async function api\([\s\S]*?\n\}/,()=>`
async function api(path=''){
  if(path==='/kit')return new Blob([await inflate('${kit}')],{type:'application/zip'});
  if(path)throw Error('Start the local app to rebuild host programs.');
  return ${data};
}`);
  const links=`document.addEventListener('click',event=>{
  const a=event.target.closest('a[href^="#"]');
  if(a){event.preventDefault();location.hash=a.getAttribute('href').slice(1)}
});`;
  const js=`
const cleanSession=document.documentElement.cloneNode(true);
// A reopened replay has data in its head. Exports start empty, even across tabs.
for(const name of ['r-session','lcd-replay','lcd-native','play-start']){
  cleanSession.querySelector('meta[name="'+name+'"]').content='';
}
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function inflate(data){
 const stream=new Blob([bytes(data)]).stream().pipeThrough(new DecompressionStream('gzip'));
 return new Uint8Array(await new Response(stream).arrayBuffer());
}
const [sampleData,sampleBytes,lcdBytes,customBytes,traceBytes,sensorBytes]=await Promise.all([
 '${packed(JSON.stringify(selected.model))}','${packed(selected.kit)}','${packed(lab.kit)}','${packed(custom.kit)}','${packed(get('trace/QNX-Hub-Trace.html'))}','${packed(sensorKit)}'
].map(inflate));
${get('twins/bench/i2c/review-return.mjs').replace('export function','function')}
${ui}
${selectionJS}
${lcdjs}
${qjs}
${rjs}
const jump=()=>{location.hash="return";el("retain").scrollIntoView({block:'start'});};
el('repeat').onclick=jump;
el('wJump').onclick=()=>{location.hash='writes'};
const frame=el('pulse');

const embeddedTrace=new TextDecoder().decode(traceBytes).replace('</style>',
  'header .brand{display:none} body:has(#trApply) header{display:none} .wrap{width:min(1232px,90%)}</style>');

function route(){
 const pulse=location.hash==='#pulses';
 const issue=location.hash==='#queue';
 const saved=!!document.querySelector('meta[name="r-session"]').content;
 const restart=location.hash==='#restart'||(!location.hash&&saved);
 const writing=location.hash==='#writes'||(!location.hash&&!saved&&!!document.querySelector('meta[name="lcd-replay"]').content);
 el('writes').hidden=!writing;
 const testing=['#regression','#checkouts'].includes(location.hash)||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='review');
 el('regression').hidden=!testing;
 const playing=location.hash==='#play'||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='play');
 el('playground').hidden=!playing;
 const sensorView=location.hash==='#sensor'||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='sensor');
 el('sensor').hidden=!sensorView;
 const comparing=location.hash==='#compare'||location.hash==='#lcd-compare'||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='compare');
 el('compare').hidden=!comparing;
 const field=location.hash==='#samples'||(!location.hash&&!sensorView&&!comparing&&!playing&&!testing&&!writing&&!saved&&!location.pathname.endsWith('/select.html'));
 el('samples').hidden=!field;
 el('restart').hidden=!restart;
 const find=!sensorView&&!comparing&&!playing&&!testing&&!writing&&!field&&!restart&&!issue&&!['#patch','#pulses','#return'].includes(location.hash);
 el('queue').hidden=!issue;
 el('legacy').hidden=sensorView||comparing||playing||testing||pulse||find||issue||restart||field||writing;
 el('finder').hidden=!find;
 frame.hidden=!pulse;
 el('tabs').querySelectorAll('a').forEach((a,i)=>a.setAttribute('aria-current',i===(sensorView||comparing?7:playing?0:testing||field||writing?1:restart?2:issue?3:find?4:pulse?6:5)?'page':'false'));
 el('actions').hidden=sensorView||comparing||playing||testing||pulse||find||issue||restart||field||writing;
 el('save-pulse').hidden=!pulse;
 if(pulse&&!frame.srcdoc){
   frame.srcdoc=embeddedTrace.replace('<script>','<script>'+${JSON.stringify(links)});
 }
 if(location.hash==='#return')el('retain').scrollIntoView({block:'start'});
 else window.scrollTo(0,0);
}
el('save-pulse').onclick=()=>download(new Blob([traceBytes],{type:'text/html'}),'QNX-Hub-Trace.html');
addEventListener('hashchange',route);route();
${regressionJS}
${playJS}
${sensorJS}`;
  const csp="default-src 'none'; script-src 'wasm-unsafe-eval' "+[js,links+script('trace/QNX-Hub-Trace.html'),script('trace/examples/fifo/QNX-Hub-Replay.html')].map(hash).join(' ')+
    "; style-src 'unsafe-inline'; img-src data:; frame-src blob: about:; base-uri 'none'; form-action 'none'";
  const tokens=get('web/style.css').match(/\n:root \{\n  --hub-paper[^]*?\n\}/)[0];
  const css=`*{box-sizing:border-box}${tokens}\n${get('web/patch.css')}\n${get('web/finder.css')}\n${get('web/queue.css')}
${get('web/restart.css')}
${get('web/samples.css')}
${get('web/lcd.css')}
${get('web/regression.css')}
${get('web/playground.css')}
${get('web/compare.css')}
${get('web/sensor.css')}
  [hidden]{display:none!important}
  .bar{background:white;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5}
  .bar>div,.brand,#tabs,#actions,.bar button{display:flex;align-items:center}
  .bar>div{height:64px;gap:36px}.brand{font-weight:720;letter-spacing:-.9px;font-size:21px;white-space:nowrap;gap:9px}
  #tabs{gap:16px;height:100%}#tabs a{border-block:3px solid transparent;color:var(--muted);letter-spacing:-.01em;font-weight:540;font-size:14px;display:flex;align-items:center;height:100%;text-decoration:none}
  #tabs a[aria-current=page]{border-bottom-color:var(--blue);color:var(--blue)}
  #actions,#save-pulse{margin-left:auto;gap:10px}.bar button{gap:6px}
  #repeat,#save-pulse{background:var(--ink);border-color:var(--ink);color:white}
  #pulse{display:block;width:100%;border:0;height:calc(100dvh - 65px)}
  @media(max-width:1260px){.bar>div{display:grid;height:auto;grid-template-columns:1fr auto;gap:0;padding-top:10px}.brand{font-size:18px;gap:6px}
  #tabs{grid-row:2;grid-column:1/3;height:40px}#tabs a{font-size:13px}.bar button{font-size:12px;padding:7px 10px}
  #actions{gap:5px}#actions svg{display:none}#pulse{height:calc(100dvh - 83px)}.retain{scroll-margin-top:95px}}
  @media(max-width:480px){#tabs{gap:0;justify-content:space-between}#tabs a{font-size:clamp(10px,2.9vw,12px)}#repeat{display:none}.brand img{width:24px}}
  @media(max-width:675px){#tabs{gap:19px;white-space:nowrap;overflow-x:auto;max-width:100%;scrollbar-width:none}#tabs a{font-size:13px}.bar>div{grid-template-columns:minmax(0,1fr) auto}.bar>div.wrap{width:94%}}
  @media(max-width:480px){#tabs{gap:9px}#tabs a{font-size:clamp(10px,2.78vw,12px)}}
  @media(max-width:565px){
    #tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));height:auto;gap:0 2px;padding:4px 0 6px}
    #tabs a{justify-content:center;height:34px;font-size:clamp(10px,2.7vw,12px);white-space:normal;text-align:center;line-height:1.1;border:0;border-radius:6px}
    #tabs a[aria-current=page]{background:#edf2ff}
    #pulse{height:calc(100dvh - 128px)}
    #samples :is(.s-fix,#sEvidence,#sReturn,#sGuide,#sDiff,#sArchive),.retain{scroll-margin-top:139px}
  }
  `;
  const body=get('web/patch.html').split('<main')[1].split('</main>')[0].replace('href="/trace.html"','href="#pulses"').replace('href="/select.html"','href="#select"');
  const actions=get('web/patch.html').split('<div class="mast-tools">')[1].split('</div>')[0].replace('Run on host','Keep this test');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="hub-home" content="">
<meta name="play-start" content="">
<meta name="r-session" content="">
<meta name="lcd-replay" content="">
<meta name="lcd-native" content="">
<title>QNX Hub · Sample fixes</title><style>${css}</style></head>
<body><header class="bar"><div class="wrap"><div class="brand"><img alt="" width="30" src="data:image/svg+xml;base64,${b64('web/icon.svg')}">QNX Hub</div>
<nav id="tabs" aria-label="Experiments"><a href="#play">Playground</a><a href="#samples">Samples</a><a href="#restart">Recovery</a><a href="#queue">Job queue</a><a href="#select">Find a fix</a><a href="#patch">Patch review</a><a href="#pulses">Pulse trace</a><a href="#compare">Compare</a></nav>
<div id="actions">${actions}</div><button id="save-pulse" hidden>Save pulse replay</button></div></header>
${get('web/sensor.html')}${get('web/compare.html')}${get('web/playground.html')}${get('web/regression.html')}${get('web/samples.html')}${get('web/lcd.html')}${get('web/restart.html')}${get('web/queue.html')}${get('web/finder.html')}<main id="legacy" hidden${body}</main><iframe id="pulse" hidden title="QNX 8 pulse replay"></iframe>
<noscript>Enable JavaScript to compare the recordings, or run recording.mjs in the source kit.</noscript>
<script type="module">${js}</script></body></html>\n`.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta name="hub-session" content="offline">');
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const html=buildReview();
  if(Buffer.byteLength(html)>=3*1024*1024)throw Error('Review exceeds the local server size limit.');
  writeFileSync(new URL('QNX-Hub-Review.html',root),html);
  if(process.argv[2]==='--sensor'&&process.argv[3]){
    writeFileSync(process.argv[3],html.replace('name="hub-home" content=""','name="hub-home" content="sensor"')
      .replace('<title>QNX Hub · Sample fixes','<title>QNX Hub · Sensor replay'),{flag:'wx',mode:0o600});
  }else if(process.argv[2]==='--compare'&&process.argv[3]){
    writeFileSync(process.argv[3],html.replace('name="hub-home" content=""','name="hub-home" content="compare"')
      .replace('<title>QNX Hub · Sample fixes','<title>QNX Hub · Compare revisions'),{flag:'wx',mode:0o600});
  }else if(process.argv[2]==='--standalone'&&process.argv[3]){
    writeFileSync(process.argv[3],html.replace('name="hub-home" content=""','name="hub-home" content="play"')
      .replace('<title>QNX Hub · Sample fixes','<title>QNX Hub · LCD Playground'),{flag:'wx',mode:0o600});
  }
}
