import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const read=path=>readFileSync(new URL('../trace/'+path,import.meta.url),'utf8').replaceAll('\r\n','\n');
const digest=s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'";
function scripts(html){
  const bodies=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  if(bodies.length!==1)throw Error('Expected a single packaged script.');
  return digest(bodies[0]);
}
export function tracePage(){
  const html=read('QNX-Hub-Trace.html');
  // The embedded FIFO example is a sandboxed srcdoc and inherits the header.
  const fifo=read('examples/fifo/QNX-Hub-Replay.html');
  const policy="default-src 'none'; script-src "+scripts(html)+' '+scripts(fifo)+
    "; style-src 'unsafe-inline'; img-src data:; frame-src 'self' about:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
  return {html,policy};
}
