import {reuseExamples} from '../lib/reuse.mjs';
import {returnExamplePatch} from './return-example.mjs';
import {sensorBundle} from '../lib/climate.mjs';
import {guardBundle} from '../lib/guards.mjs';
import {motorKitFiles} from '../twins/bench/motorkit/check.mjs';
import {zip} from '../lib/archive.mjs';
import {reviewTemplate} from './build-sensor-review.mjs';
import {playgroundData} from '../lib/playground.mjs';
import {reviewGzip} from './review-gzip.mjs';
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
  // Reuse the replay already packed in the trace. Client-side extraction is
  // JSON only and the build requires an exact match, including the inline JS.
  const trace=get('trace/QNX-Hub-Trace.html');
  const tracePayload=/\nconst data=(.*);\n/;
  if(JSON.parse(trace.match(tracePayload)[1]).fifo!==get('trace/examples/fifo/QNX-Hub-Replay.html'))
    throw Error('Rebuild trace/scripts/build.mjs to update the embedded replay.');
  // Store each offline kit once. Keep the uncompressed bytes intact for ZIP ranges.
  const packed=body=>reviewGzip(body).toString('base64');
  const embed=payload=>JSON.stringify(payload).replaceAll('<','\\u003c');
  const checkout='twins/bench/i2c/checkout/';
  const pair=['library','fixed'].map(k=>JSON.parse(get(checkout+k+'.json')));
  const inline=path=>get(path).replaceAll('export async function ','async function ').replaceAll('export function ','function ').replaceAll('export const ','const ');
  const selectionJS=[inline('twins/bench/i2c/recovery/binding.mjs'),inline('web/samples.mjs'),inline('twins/bench/i2c/recovery/review.mjs'),inline('twins/bench/i2c/selection/solve.mjs'),inline('web/append.mjs'),inline('web/finder.mjs'),
    "const {catalog:selectedSampleModel,builds:nativeIndex,examples:patchExamples,recordings:samplePair,extras:extraViews}=JSON.parse(new TextDecoder().decode(sampleData));const sampleKit=()=>sampleBytes;mountFinder(selectedSampleModel,sampleKit);mountSamples(selectedSampleModel,sampleKit);"].join('\n');
  const lab=writeLab();
  const lcdjs=['(()=>{',inline('lcd/stream.mjs'),inline('lcd/check.mjs').replace(/^import .*\n/,''),inline('web/lcd.mjs'),
    "mountWrites("+embed(lab.model)+",()=>lcdBytes);})();"].join('\n');
  const index=checkoutModel();
  const regressionJS=[
    'const reviewIO=(()=>{',
    'const {inspectCheckout, changes}=(()=>{',inline(checkout+'judge.mjs'),'return {inspectCheckout, changes};})();',
    ...['lcd/stream.mjs','contribute/protocol.mjs','contribute/review.mjs',checkout+'report.mjs','web/regression.mjs'].map(path=>inline(path).replace(/^import .*$/gm,'')),
    'return mountRegression('+embed(custom.model)+',nativeIndex,samplePair,customBytes,sampleKit);})();'
  ].join('\n');
  const motor=motorKitFiles();
  const examples={
    manifest:reuseExamples(index,selected.model.impact.original),
    field:JSON.parse(get('twins/bench/field/host.json')),
    fieldLinux:JSON.parse(get('twins/bench/field/linux.json')),
    fieldGuest:JSON.parse(get('twins/bench/field/qnx.json')),
    combined:{patch:get('climate/all-seven.patch'),source:'ceb1b903ac660e36f5daf57612f3feafdf961d93f784d1b6819a709e7f5c4bcd',
      packet:JSON.parse(get('climate/verified/seven-qnx.json')),host:JSON.parse(get('climate/verified/seven-host.json'))},
    practice:{patch:returnExamplePatch(),source:'b9f9995b5b297340e0dc75d67dc38101bf66bc81e586f97cb35a93435d1d64d8',
      packet:JSON.parse(get(checkout+'example-host.json'))}
  };
  const snapshotMark=get('web/icon.svg').trim().replace(/^<svg[^>]*>|<\/svg>$/g,'');
  const impactJS=[
    '(()=>{',
    ...[checkout+'judge.mjs',checkout+'diff.mjs',checkout+'impact.mjs',checkout+'return.mjs',checkout+'copies.mjs','twins/bench/field/judge.mjs','web/field.mjs','twins/bench/i2c/recovery/compare.mjs','web/impact-tools.mjs','web/impact-snapshot.mjs','web/impact.mjs'].map(p=>inline(p).replace(/^import .*$/gm,'')),
    'const snapshotMark='+embed(snapshotMark)+';',
    'mountImpact(nativeIndex,selectedSampleModel,sampleKit,'+embed(JSON.parse(motor['motorkit/host.json']))+',motorBytes,patchExamples);})();'
  ].join('\n');
  const playable=playgroundData(lab.model,custom.model);
  const playJS=[
    '(()=>{',
    ...['lcd/stream.mjs','contribute/protocol.mjs','contribute/review.mjs','playground/engine.mjs','playground/return.mjs','web/playground.mjs','contribute/delta.mjs','twins/bench/i2c/recovery/compare.mjs','web/compare.mjs'].map(path=>inline(path).replace(/^import .*$/gm,'')),
    'const clients=extraViews.playground,settings='+embed(custom.model)+';',
    'mountPlayground(clients,async()=>new TextDecoder().decode(await inflate('+embed(playable.compressed)+')),settings,customBytes);',
    'mountComparison(clients,settings,customBytes,reviewIO,selectedSampleModel,sampleKit);})();'
  ].join('\n');
  const {kit:sensorKit,archive,...sensor}=sensorBundle();
  const guards=guardBundle(sensor.native);
  const reviewPage=reviewTemplate({...sensor,archive});
  const sensorJS=[
    '(()=>{',
    ...['climate/model.mjs','climate/replay.mjs','climate/handoff.mjs','climate/pair.mjs','climate/scan.mjs','climate/cover.mjs','climate/guard-files.mjs','web/guard.mjs','web/sensor.mjs'].map(p=>inline(p).replace(/^import .*$/gm,'')),
    'mountSensor('+embed(sensor)+',sensorBytes,new TextDecoder().decode(reviewBytes),JSON.parse(new TextDecoder().decode(guardData)),guardKit);})();'
  ].join('\n');
  const rb=recoveryBundle();
  const rjs=['(()=>{',inline('continuity/review.mjs'),inline('web/restart.mjs'),
    "mountRestart(extraViews.restart,()=>retryKit.slice(),()=>retryPage.slice());})();"].join('\n');
  const q=queueBundle();
  const qjs=["(()=>{",inline('twins/bench/i2c/queue/judge.mjs'),inline('twins/bench/i2c/queue/gate-model.mjs'),inline('web/queue.mjs'),
    "mountQueue(extraViews.queue,()=>queueBytes.slice());})();"].join('\n');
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
for(const name of ['r-session','lcd-replay','lcd-native','play-start','hub-sensor-request']){
  cleanSession.querySelector('meta[name="'+name+'"]').content='';
}
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function inflate(data){
 const stream=new Blob([bytes(data)]).stream().pipeThrough(new DecompressionStream('gzip'));
 return new Uint8Array(await new Response(stream).arrayBuffer());
}
const [sampleData,sampleBytes,lcdBytes,customBytes,traceBytes,sensorBytes,reviewBytes,guardData,guardKit,retryKit,retryPage,queueBytes,motorBytes]=await Promise.all([
 '${packed(JSON.stringify({catalog:selected.model,builds:index,recordings:pair,examples,extras:{restart:rb.model,queue:q.model,playground:playable.model}}))}','${packed(selected.kit)}','${packed(lab.kit)}','${packed(custom.kit)}','${packed(get('trace/QNX-Hub-Trace.html'))}','${packed(sensorKit)}','${packed(reviewPage)}',
 '${packed(JSON.stringify(guards.record))}','${packed(guards.kit)}','${packed(rb.kit)}','${packed(get('QNX-Retry-Lab.html'))}'
, '${packed(q.kit)}','${packed(zip(motor))}'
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
const pulsePage=JSON.parse(embeddedTrace.match(${tracePayload})[1]).fifo;

${get('web/review-nav.mjs')}
const reviewNav=mountReviewNav();
function route(){
 const patch=location.hash==='#pulse-patch';
 const pulse=patch||location.hash==='#pulses';
 const issue=location.hash==='#queue';
 const saved=!!document.querySelector('meta[name="r-session"]').content;
 const home=document.querySelector('meta[name="hub-home"]').content;
 const localStart=!location.pathname.endsWith('/select.html')&&!home&&
   !['lcd-replay','hub-sensor-request','play-start','lcd-native'].some(n=>document.querySelector('meta[name="'+n+'"]').content);
 const impact=['#impact','#combined','#field','#copies','#motor'].includes(location.hash)||(!location.hash&&!saved&&(localStart||home==='impact'||home==='combined'));
 el('impact').hidden=!impact;
 const restart=location.hash==='#restart'||(!location.hash&&saved);
 const writing=location.hash==='#writes'||(!location.hash&&!saved&&!!document.querySelector('meta[name="lcd-replay"]').content);
 el('writes').hidden=!writing;
 const testing=['#regression','#checkouts'].includes(location.hash)||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='review');
 el('regression').hidden=!testing;
 const playing=location.hash==='#play'||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='play');
 el('playground').hidden=!playing;
 const guards=location.hash==='#guards'||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='guards');
 const sensorView=guards||location.hash==='#sensor'||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='sensor');
 el('sensor').hidden=!sensorView;
 el('sensor').classList.toggle('view-guards',guards);
 el('gdPanel').hidden=!guards;
 for(const a of el('sensor').querySelectorAll('.st-sections a')){
   if(a.hash===(guards?'#guards':'#sensor'))a.setAttribute('aria-current','page');
   else a.removeAttribute('aria-current');
 }
 const comparing=location.hash==='#compare'||location.hash==='#lcd-compare'||(!location.hash&&!writing&&!saved&&document.querySelector('meta[name="hub-home"]').content==='compare');
 el('compare').hidden=!comparing;
 const field=location.hash==='#samples'||(!location.hash&&!impact&&!sensorView&&!comparing&&!playing&&!testing&&!writing&&!saved&&!location.pathname.endsWith('/select.html'));
 el('samples').hidden=!field;
 el('restart').hidden=!restart;
 const find=!impact&&!sensorView&&!comparing&&!playing&&!testing&&!writing&&!field&&!restart&&!issue&&!pulse&&!['#patch','#return'].includes(location.hash);
 el('queue').hidden=!issue;
 el('legacy').hidden=impact||sensorView||comparing||playing||testing||pulse||find||issue||restart||field||writing;
 el('finder').hidden=!find;
 frame.hidden=!pulse;
 const active=impact?(location.hash==='#field'?'#field':'#impact'):
   sensorView?(guards?'#guards':'#sensor'):comparing?'#compare':playing?'#play':
   testing?(location.hash==='#checkouts'?'#checkouts':'#regression'):writing?'#writes':
   field?'#samples':restart?'#restart':issue?'#queue':find?'#select':patch?'#pulse-patch':pulse?'#pulses':'#patch';
 reviewNav(active);
 el('actions').hidden=impact||sensorView||comparing||playing||testing||pulse||find||issue||restart||field||writing;
 el('save-pulse').hidden=!pulse;
 if(pulse&&frame.dataset.view!==active){
   frame.dataset.view=active;
   frame.srcdoc=patch?pulsePage.replace('</style>','.top .brand{display:none} .top{display:flex}.top #mode{flex:1;max-width:max-content}</style>'):
     embeddedTrace.replace('<script>','<script>'+${JSON.stringify(links)});
 }
 if(location.hash==='#return')el('retain').scrollIntoView({block:'start'});
 else window.scrollTo(0,0);
}
el('save-pulse').onclick=()=>{
  const patch=frame.dataset.view==='#pulse-patch';
  download(new Blob([patch?pulsePage:traceBytes],{type:'text/html'}),patch?'QNX-Hub-Replay.html':'QNX-Hub-Trace.html');
};
addEventListener('hashchange',route);route();
${regressionJS}
${impactJS}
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
${get('web/guard.css')}
${get('web/impact.css')}
${get('web/impact-tools.css')}
${get('web/field.css')}
${get('web/review-nav.css')}
  `;
  const body=get('web/patch.html').split('<main')[1].split('</main>')[0].replace('href="/trace.html"','href="#pulses"').replace('href="/select.html"','href="#select"').replace('href="/select.html#impact"','href="#impact"');
  const actions=get('web/patch.html').split('<div class="mast-tools">')[1].split('</div>')[0].replace('Run on host','Keep this test');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="hub-home" content="">
<meta name="hub-sensor-request" content="">
<meta name="play-start" content="">
<meta name="r-session" content="">
<meta name="lcd-replay" content="">
<meta name="lcd-native" content="">
<title>QNX Hub · Sample fixes</title><style>${css}</style></head>
<body><header class="bar"><div class="wrap"><a class="brand" aria-label="QNX Hub · Review a Git patch" href="#impact"><img alt="" width="30" src="data:image/svg+xml;base64,${b64('web/icon.svg')}">QNX Hub</a>
${get('web/review-nav.html')}
<div id="actions">${actions}</div><button id="save-pulse" hidden>Save pulse replay</button></div></header>
${get('web/impact.html').replace('<!-- field -->',get('web/field.html')).replace('<!-- patch-tools -->',get('web/impact-tools.html'))}
${get('web/sensor.html')}${get('web/compare.html')}${get('web/playground.html')}${get('web/regression.html')}${get('web/samples.html')}${get('web/lcd.html')}${get('web/restart.html')}${get('web/queue.html')}${get('web/finder.html')}<main id="legacy" hidden${body}</main><iframe id="pulse" hidden title="QNX 8 pulse replay"></iframe>
<noscript>Enable JavaScript to compare the recordings, or run recording.mjs in the source kit.</noscript>
<script type="module">${js}</script></body></html>\n`.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta name="hub-session" content="offline">');
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const html=buildReview();
  if(Buffer.byteLength(html)>=3*1024*1024)throw Error('Review exceeds the local server size limit.');
  writeFileSync(new URL('QNX-Hub-Review.html',root),html);
  if(process.argv[2]==='--combined'&&process.argv[3]){
    writeFileSync(process.argv[3],html.replace('name="hub-home" content=""','name="hub-home" content="combined"')
      .replace('<title>QNX Hub · Sample fixes','<title>QNX Hub · Sensor repair'),{flag:'wx',mode:0o600});
  }else if(process.argv[2]==='--impact'&&process.argv[3]){
    writeFileSync(process.argv[3],html.replace('name="hub-home" content=""','name="hub-home" content="impact"')
      .replace('<title>QNX Hub · Sample fixes','<title>QNX Hub · Patch impact'),{flag:'wx',mode:0o600});
  }else if(process.argv[2]==='--guards'&&process.argv[3]){
    writeFileSync(process.argv[3],html.replace('name="hub-home" content=""','name="hub-home" content="guards"')
      .replace('<title>QNX Hub · Sample fixes','<title>QNX Hub · Regression tests'),{flag:'wx',mode:0o600});
  }else if(process.argv[2]==='--sensor'&&process.argv[3]){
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
