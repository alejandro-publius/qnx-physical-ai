import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { C_SOURCE, pulseLab, pulseReport } from '../runtime/priority/hub-priority.mjs';
import { mount } from '../web/priority/mount.mjs';
const read = name => readFileSync(new URL('../'+name, import.meta.url), 'utf8').replaceAll('\r\n','\n');
const hash = data => "'sha256-"+createHash('sha256').update(data).digest('base64')+"'";
export function priorityPage(live=false){
  const matrix=JSON.parse(read('runtime/priority/expected.json'));
  const recording=read('runtime/priority/host-all.txt');
  const summary=pulseReport(pulseLab()).verify(recording,matrix);
  if(summary.mode!=='ALL'||summary.reported!=='HOST') throw Error('Expected a full host run');
  const grid=Array.from({length:20},(_,i)=>'.pos'+(i+1)+'{grid-column-start:'+(i+1)+'}.end'+(i+1)+'{grid-column-end:'+(i+1)+'}').join('\n');
  const css=[read('web/priority/base.css'),read('web/priority/timeline.css'),grid].join('\n');
  const data=JSON.stringify([matrix,read('runtime/priority/hub-priority.mjs'),C_SOURCE,recording]).replaceAll('<','\\u003c');
  const js=[pulseLab,pulseReport,mount].map(fn=>fn.toString()).join('\n')+'\nconst api=pulseLab(); mount(document.getElementById("hubPriority"),api,pulseReport(api),...'+data+');';
  const policy="default-src 'none'; script-src "+hash(js)+"; style-src "+hash(css)+"; base-uri 'none'; form-action 'none'";
  const values={css,js,policy,icon:read('web/icon.svg'),controls:read('web/priority/controls.html'),
    nav:live?'<a href="/trace.html">See the QNX kernel trace →</a>':'<span>Offline replay</span>'};
  const html=read('web/priority/index.html').replace(/<!--(\w+)-->/g,(_,key)=>values[key]);
  return {html,policy:policy+"; frame-ancestors 'none'"};
}
