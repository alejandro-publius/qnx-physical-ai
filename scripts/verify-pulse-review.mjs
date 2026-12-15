// Run with Node 22.14+. Requires Python 3. No user paths, SDK, compilation, or network.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {archive} from '../trace/examples/fifo/native/verify.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const boots=archive();
const files=['8','quiet','lease'].map(rule=>{
 const path=resolve(root,'trace/examples/fifo/evidence/reports/'+rule+'.xml');
 const r=Pairs.report(boots.slice(2),rule,null);
 assert.equal(r.xml,readFileSync(path,'utf8'));
 console.log(rule, r.tests.length-r.failures.length+'/'+r.tests.length);
 return path;
});
function compare(args,expected,summary){
 const r=spawnSync(process.execPath,[resolve(root,'tools/port-review/gate.mjs'),...args],{encoding:'utf8',timeout:15000});
 assert.equal(r.status,expected,r.stderr);
 const first=r.stdout.split('\n')[0];
 assert(first.includes(summary),first);console.log(first);
}
compare(files.slice(0,2),1,'32 lost · 4 gained');
compare([files[0],files[1],'--rerun',files[2]],0,'64/64 required passes retained');
console.log('PASS · two-process QNX records → three JUnit reports → repaired suite');
