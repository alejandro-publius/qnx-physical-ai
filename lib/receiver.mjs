import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeSuite, sample, kitFiles } from '../runtime/receiver/suite.mjs';
import { zip } from './archive.mjs';

const text = name => readFileSync(new URL('../web/'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const hash = value => "'sha256-"+createHash('sha256').update(value).digest('base64')+"'";

export function receiverPage(live=false) {
  const data = sample(makeSuite());
  const kit = zip(kitFiles(data.suite,data.plan));
  const record = JSON.stringify({...data,archive:kit.toString('base64')}).replaceAll('<','\\u003c');
  const css = text('receiver.css');
  const js = "'use strict';\n"+text('receiver-model.mjs').replace(/^export /gm,'')+'\n'+text('receiver.mjs');
  const allowed = live ? "'self' " : '';
  const policy = `default-src 'none'; base-uri 'none'; script-src ${allowed}${hash(js)}; style-src ${allowed}${hash(css)}; img-src ${live?"'self'":"'none'"}; form-action 'none'`;
  const shared = '<link rel="stylesheet" href="/style.css"><script type="module" src="/icons.mjs"></script><link rel="icon" href="/icon.svg">';
  const header = '<header class="mast" data-hub-nav="receiver"><div class="mast-tools"></div></header>';
  const standalone = '<header class="offline"><div>'+text('icon.svg')+
    '<span><b>QNX</b> Hub</span><small>Offline review</small></div></header>';
  const html = text('receiver.html')
    .replace('<!--policy-->',()=>live?'':`<meta http-equiv="Content-Security-Policy" content="${policy}">`)
    .replace('<!--shared-->',()=>live?shared:'')
    .replace('<!--navigation-->',()=>live?header:standalone)
    .replace('/*skin*/',()=>css)
    .replace('/*logic*/',()=>js)
    .replace('<!--record-->',()=>record);
  return {html,kit,policy:policy+"; frame-ancestors 'none'"};
}
