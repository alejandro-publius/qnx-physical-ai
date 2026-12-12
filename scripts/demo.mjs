// Write a standalone, offline HTML replay to stdout. No code or paths from a case are embedded.
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { runReplay, verifyReplay } from '../replay/evidence.mjs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const scenario = JSON.parse(read('replay/late-score.json'));
const recordings = {
  displayLab: JSON.parse(read('web/sample-report.json')),
  study: JSON.parse(read('web/demo-study.json')),
  campaign: JSON.parse(read('web/bench-study.json')),
};
for (const consumer of ['scoreboard', 'platform']) {
  const run = async (mode) => verifyReplay(await runReplay(scenario, consumer, mode, 'host'));
  const legacy = await run('legacy'),
    fixed = await run('fixed');
  if (legacy.firstMismatch !== 5 || !fixed.passed) throw Error('Demo outcomes changed.');
  recordings[consumer] = { legacy, fixed, source: 'recording' };
}

// Pack the fixed set of first-party modules into private scopes, in
// dependency order. Only named imports and declaration exports are allowed.
const linked = new Map();
const code = [
  'web/icons.mjs',
  'replay/model.mjs',
  'replay/reduce.mjs',
  'replay/study.mjs',
  'lab/bench.mjs',
  'replay/casebook.mjs',
  'web/compare.mjs',
  'web/bench.mjs',
  'web/casebook.mjs',
  'web/replay.mjs',
  'web/workspace.mjs',
]
  .map((file, index) => {
    const names = [];
    const body = read(file)
      .replace(/^import\s*\{([\w\s,]+)\}\s*from\s*['"]([.\w\/-]+)['"];?/gm, (_, list, ref) => {
        const dep = linked.get(posix.join(posix.dirname(file), ref));
        if (!dep) throw Error('Unresolved demo dependency: ' + ref);
        return 'const {' + list + '} = ' + dep + ';';
      })
      .replace(/^export ((?:async )?(?:function|const) (\w+))/gm, (_, decl, name) => {
        names.push(name);
        return decl;
      });
    if (!names.length || /^(?:import |export )|<\/script/im.test(body))
      throw Error('Unsupported declaration in ' + file);
    const id = 'bundle' + index;
    linked.set(file, id);
    return 'const ' + id + ' = (() => {\n' + body + '\nreturn {' + names.join(',') + '};\n})();';
  })
  .join('\n');
const css = ['style', 'replay', 'workspace', 'compare', 'bench', 'casebook']
  .map((name) => read('web/' + name + '.css'))
  .join('\n')
  .replaceAll("url('/chip.svg')", 'none');
const app = `
const {createWorkspace,tools}=${linked.get('web/workspace.mjs')};
const {icon}=${linked.get('web/icons.mjs')};
const $ = selector => document.querySelector(selector);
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
const go=page=>{if(location.hash==='#'+page)render();else location.hash=page;};
const work=createWorkspace({main,dlg,h,modal,btn,jsonFile,chooseFile,go,fail,readJSON,recordings:${JSON.stringify(recordings).replaceAll('<', '\\u003c')}});
function render() {
  work.stop();
  dlg.close();
  const key=location.hash.slice(1);
  const active=Object.hasOwn(tools,key)?key:'compare';
  document.title=tools[active][1]+' · QNX Hub';
  $('#message').textContent='';
  $('#message').className='';
  $('#nav').innerHTML=Object.entries(tools).map(([name,[sym,label]])=>'<a href="#'+name+'" '+(active===name?'aria-current="page"':'')+'>'+icon(sym,17)+label+'</a>').join('');
  work.show(active);
  window.scrollTo(0,0);
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');
  if(!el||el.disabled)return;
  for(const box of document.querySelectorAll('#issue, #message')){box.textContent='';box.className='';}
  if(el.dataset.act==='close')return dlg.close();
  work.replay.action(el).catch(fail);
});
window.addEventListener('hashchange',render);
render();
`;
console.log(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>QNX Hub · Developer tools</title>
<link rel="icon" href="data:,"><style>${css}</style></head>
<body class="ws-demo"><header><div class="contain top"><a class="brand" id="brand" href="#compare">QNX<span>Hub</span></a><nav id="nav" aria-label="Main"></nav><span class="actions tagline">Offline demo · Host recordings</span></div></header>
<div class="contain"><div id="message" role="alert"></div></div>
<main class="contain"><noscript>Open this file in a browser with JavaScript enabled.</noscript></main>
<footer class="contain">QNX Hub · Independent community project<span>Simulated displays · No physical device</span></footer>
<dialog id="dialog" aria-labelledby="modal-title"></dialog>
<script type="module">${code}
${app}
$('#brand').insertAdjacentHTML('afterbegin',icon('chip',25));
</script></body></html>`);
