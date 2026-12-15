import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const safe=value=>JSON.stringify(value).replaceAll('<','\\u003c');
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const hash=body=>"'sha256-"+createHash('sha256').update(body).digest('base64')+"'";

// Hash the code once. Only the inert, validated request varies between kits.
export function reviewTemplate({model,capture,patchHash,native,archive}){
  const source=['climate/model.mjs','climate/replay.mjs','climate/handoff.mjs','climate/pair.mjs','web/sensor-review.mjs'];
  const script=source.map(f=>read(f).replace(/^import .*$/gm,'').replace(/^export (function|const) /gm,'$1 '))
    .concat('startComparison('+safe({model,capture,patchHash,serial:native.serial,archive})+');').join('\n');
  if(/<\/script/i.test(script))throw Error('Unexpected script terminator.');
  const styles=read('web/sensor-review.css');
  const policy="default-src 'none'; script-src 'wasm-unsafe-eval' "+hash(script)+
    "; style-src "+hash(styles)+"; img-src data:; base-uri 'none'; form-action 'none'";
  const notices=['climate/NOTICE.md','climate/LICENSE','LICENSE'].map(read).join('\n\n');
  return read('web/sensor-review.html')
    .replace('@@ICON@@',()=>read('web/icon.svg').replace('<svg ','<svg width="28" height="28" aria-hidden="true" '))
    .replace('@@POLICY@@',()=>policy).replace('@@STYLES@@',()=>styles)
    .replace('@@NOTICES@@',()=>escape(notices)).replace('@@SCRIPT@@',()=>script);
}
