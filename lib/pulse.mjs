import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {filesFor} from '../web/pulse/kit.mjs';
import {zip} from './archive.mjs';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const hash=text=>"'sha256-"+createHash('sha256').update(text).digest('base64')+"'";
export const selection={trace:'PPPPPRRPRRRR',slots:2,policy:2,step:7};
export function sources(){
  const files={LICENSE:read('LICENSE')};
  for(const f of ['README.md','inspect.mjs','verify.mjs','pulse.c'])files[f]=read('runtime/pulse/'+f);
  for(const f of ['model.mjs','evidence.mjs'])files[f]=read('web/pulse/'+f);
  return files;
}
export const pulseKit=(pick=selection)=>zip(filesFor(sources(),pick));

export function pulsePage(live=false){
  const js=read('web/pulse/app.js');
  const css=read('web/pulse/style.css');
  const data=JSON.stringify(sources()).replaceAll('<','\\u003c');
  const base=live?"'self' ":'';
  const policy=`default-src 'none'; script-src ${base}${hash(js)}; style-src ${base}${hash(css)}; img-src ${base}data:; base-uri 'none'; form-action 'none'`;
  const shared='<link rel="stylesheet" href="/style.css"><script type="module" src="/icons.mjs"></script><link rel="icon" href="/icon.svg">';
  const nav='<header class="mast" data-hub-nav="pulse"><div class="mast-tools"></div></header>';
  const offline='<header class="solo"><div>'+read('web/icon.svg')+'<b>QNX Hub</b><span>Offline review</span></div></header>';
  const html=read('web/pulse/index.html')
    .replace('<!--priority-->',()=>live?'<a href="/priority.html">Try mixed priorities →</a>':'')
    .replace('<!--shared-->',()=>live?shared:`<meta http-equiv="Content-Security-Policy" content="${policy}">`)
    .replace('<!--nav-->',()=>live?nav:offline)
    .replace('/*css*/',()=>css)
    .replace('<!--data-->',()=>data)
    .replace('/*js*/',()=>js);
  return {html,policy:policy+"; frame-ancestors 'none'"};
}
