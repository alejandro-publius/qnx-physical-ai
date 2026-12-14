// Only synthetic framing in memory. These tests cannot produce a target receipt.
import assert from 'node:assert/strict';
import {checkSerial} from './verify.mjs';
import {readFileSync} from 'node:fs';
import {pulseReport,pulseLab} from './hub-priority.mjs';
const host=readFileSync(new URL('./host-all.txt',import.meta.url),'utf8');
const id='a'.repeat(32),program='b'.repeat(64),prefix='PRIORITY-'+id+'-';
const markers=['HUB-SERIAL-ONLY-v1','HUB-PROGRAM-'+program,prefix+'BEGIN',prefix+'QUICK-END',prefix+'END'];
const fake=[...markers.slice(0,3),'QNX','8.0.0','x86_64','HUBP1 QUICK QNX 8.0.0 x86_64',...pulseReport(pulseLab()).quick(),'END',markers[3],
  ...host.trimEnd().replace('ALL HOST','ALL QNX 8.0.0 x86_64').split('\n'),markers[4],''];
const parse=s=>checkSerial(s,id,program,host);
const fixture=fake.join('\n');
const reference=parse(fixture.replaceAll('\n','\r\n'));
assert.equal(reference.totals.cycle.falseAlerts,2584);
assert.equal(reference.totals.receive.falseAlerts,1908);
assert.deepEqual(reference.totals.check,{cases:640512,required:449432,falseAlerts:0,missed:0});
let n=0;
const reject=f=>{assert.throws(f);n++};
for(let j=0;j<fake.length-1;j++){
  const copy=fake.slice();
  copy[j]+='!';
  reject(()=>parse(copy.join('\n')));
}
for(const m of markers)reject(()=>parse(fixture+m+'\n'));
for(const text of [host,fixture.slice(0,-10),fixture+prefix+'FAILED',fixture.replace('ALL QNX 8.0.0 x86_64','ALL HOST'),fixture.replace('QUICK QNX 8.0.0','QUICK QNX 7.1.0')])reject(()=>parse(text));
reject(()=>checkSerial(fixture,'0'.repeat(32),program,host));
reject(()=>checkSerial(fixture,id,'0'.repeat(64),host));
console.log('PASS  Synthetic parser test only. Rejected '+n+' malformed, changed or mismatched inputs. No target execution.');
