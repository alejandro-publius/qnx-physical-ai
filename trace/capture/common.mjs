import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import './verify.js';
export const root=fileURLToPath(new URL('../',import.meta.url));
export const read=p=>readFileSync(root+p,'utf8');
export const sha=x=>createHash('sha256').update(x).digest('hex');
export const probe=read('capture/transport.c'),source=sha(probe);
const src=read('lab/hub-priority.mjs');
const code=src.slice(src.indexOf('function pulseLab()'),src.indexOf('function runCLI('));
export const {engine,report}=Function(code+'\nconst engine=pulseLab();return {engine,report:pulseReport(engine)}')();
export const check=async pack=>{
  const checked=HubTransport.validate(pack,source,engine,report);
  await HubTransport.integrity(pack,sha);
  return checked;
};
