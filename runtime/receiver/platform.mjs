// Exercise the original station program as a separate process for every case.
// Keep replay/platform.c and its transport identical to the recorded source.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { sha } from '../replay/record.mjs';
import { makeSuite, read } from './suite.mjs';
import { display } from '../../web/release/model.mjs';

export function station(suite, ids) {
  const cwd=mkdtempSync(join(tmpdir(),'hub-station-'));
  try {
    const sources = ['platform.c','transport.h'].map(name=>{
      const text=read('../replay/'+name);
      writeFileSync(join(cwd,name),text);
      return sha(text);
    });
    execFileSync('cc',['-std=c11','-O2','-Wall','-Wextra','-Werror','-pthread','platform.c','-o','sign'],{cwd,timeout:15000});
    const replies = ['legacy','fixed'].map(mode=>ids.map(id=>{
      const rows=suite.cases[id].map(row=>row.slice(0,3));
      const input=[rows.length,...rows.map(r=>r.join(' '))].join('\n')+'\n';
      const out=execFileSync('./sign',['host',mode],{cwd,input,encoding:'utf8',timeout:4000});
      const expected=display(rows,mode==='legacy');
      assert.equal(out,expected.join('\n')+'\n',mode+' differs in case '+(id+1));
      return out.trim().split('\n').map(Number);
    }));
    return {sources,replies};
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2);
  assert.ok(!args.length || (args.length===1 && args[0]==='--record'));
  const suite=makeSuite();
  const {sources,replies}=station(suite,suite.cases.map((_,i)=>i));
  const results=replies.map(rows=>({target:'host',suite:suite.id,
    answers:rows.flat().map(n=>String(n).padStart(2,'0')).join('')}));
  const record={sources,results};
  if (args.length) writeFileSync(new URL('station.json',import.meta.url),JSON.stringify(record,null,2)+'\n');
  assert.deepEqual(JSON.parse(read('station.json')),record);
  console.log('Checked both station modes in '+suite.cases.length*2+' separate host processes.');
}
