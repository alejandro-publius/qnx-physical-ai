// Write a standalone, offline HTML replay to stdout. No code or paths from a case are embedded.
import { readFileSync } from 'node:fs';
import { runReplay, verifyReplay } from '../replay/evidence.mjs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const scenario = JSON.parse(read('replay/late-score.json'));
const recordings = { displayLab: JSON.parse(read('web/sample-report.json')) };
for (const consumer of ['scoreboard', 'platform']) {
  const run = async (mode) => verifyReplay(await runReplay(scenario, consumer, mode, 'host'));
  const legacy = await run('legacy'),
    fixed = await run('fixed');
  if (legacy.firstMismatch !== 5 || !fixed.passed) throw Error('Demo outcomes changed.');
  recordings[consumer] = { legacy, fixed, source: 'recording' };
}

// Inline three known first-party modules. The preview reads data files only.
const code = ['replay/model.mjs', 'web/icons.mjs', 'web/replay.mjs']
  .map((file) =>
    read(file)
      .replace(/^import .*from ['"]\.\.\/replay\/model\.mjs['"];?\s*$/m, '')
      .replace(/^export /gm, ''),
  )
  .join('\n');
if (/^import |<\/script/i.test(code) || /^import /m.test(code))
  throw Error('Unexpected demo dependency.');
const css = (read('web/style.css') + '\n' + read('web/replay.css')).replaceAll(
  "url('/chip.svg')",
  'none',
);
const app = `
const main = $('main'), dlg = $('dialog');
const h = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const btn = (act,label,name,kind='',extra='')=>'<button type="button" data-act="'+act+'" class="'+kind+'" '+extra+'>'+(name?icon(name,16):'')+h(label)+'</button>';
function modal(title,html,wide=false){
  dlg.className=wide?'wide':'';
  dlg.innerHTML='<div class="modal-head"><h2 id="modal-title">'+h(title)+'</h2>'+btn('close','Close','x')+'</div><div class="modal-body"><div id="issue" role="alert"></div>'+html+'</div>';
  dlg.showModal();
}
function fail(e){
  const box=dlg.open?$('#issue'):$('#message');
  box.className='alert';
  box.textContent=e.message;
}
function chooseFile(accept,cb){
  const input=document.createElement('input');
  input.type='file';input.accept=accept;
  input.onchange=()=>{if(input.files.length)cb([input.files[0]]).catch(fail);};
  input.click();
}
async function readJSON(file){
  if(file.size>32768) throw Error('Please choose a JSON file under 32 KiB.');
  return JSON.parse(await file.text());
}
function jsonFile(name,data){
  const link=document.createElement('a');
  link.download=name;
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
const view=createReplayView({main,dlg,h,modal,btn,jsonFile,chooseFile,readJSON,recordings:${JSON.stringify(recordings).replaceAll('<', '\\u003c')}});
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');
  if(!el||el.disabled)return;
  for(const box of document.querySelectorAll('#issue, #message')){box.textContent='';box.className='';}
  if(el.dataset.act==='close')return dlg.close();
  view.action(el).catch(fail);
});
view.open().catch(fail);
`;
console.log(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Fork a failure · QNX Hub</title>
<style>${css}
.rp-offline{padding:18px 0;display:flex;align-items:center;justify-content:space-between;gap:12px}
.rp-offline strong{font-size:20px;letter-spacing:-.8px;color:#122747}
.rp-offline span{color:#526982;font-size:13px}
.rp-offline svg{color:#2855d5;margin-right:6px}
</style></head>
<body><header><div class="contain rp-offline"><strong id="brand">QNX Hub</strong><span>Offline demo · Host recordings</span></div></header>
<div class="contain"><div id="message" role="alert"></div></div>
<main class="contain"><noscript>Open this file in a browser with JavaScript enabled.</noscript></main>
<footer class="contain">QNX Hub · Independent community project<span>Simulated displays · No physical device</span></footer>
<dialog id="dialog" aria-labelledby="modal-title"></dialog>
<script type="module">${code}
${app}
$('#brand').insertAdjacentHTML('afterbegin',icon('chip',25));
</script></body></html>`);
