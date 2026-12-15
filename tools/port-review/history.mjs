// Rebuild three case studies from 11 original reports. No third-party code runs.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {deepStrictEqual as equal,ok} from 'node:assert/strict';
import {join} from 'node:path';
import {utilities} from './extract-utilities.mjs';
import {releaseTests} from './extract-releases.mjs';
import {gate,parseReport} from './gate.mjs';

const pins = JSON.parse(readFileSync(new URL('history-pins.json',import.meta.url)));
const pilot = 'HyunsikParker/portpilot/9cd300a15c7e2624b55af4748982378f6f360bc9/results/';
const porter = 'thegoodengineers/qnx-porter/';
const refs = ['f591d9641dbdbb1348a79612ab26f95053794682','8e3ba5784faf392b9f3e978c79a5d07512dad7fb'];
const destination = new URL('../../web/port-history.mjs',import.meta.url);
const digest = b => createHash('sha256').update(b).digest('hex');
const [dir, mode, ...extra] = process.argv.slice(2);
const allowWrite = dir && !dir.startsWith('-') && mode === '--write';
if (!dir || (mode && !allowWrite) || extra.length || (dir.startsWith('-') && !['--fetch','--check'].includes(dir)))
  throw Error('Use history.mjs --check, --fetch or LOCAL_DIRECTORY [--write].');
const seen=new Set();
async function load(filename, path) {
  const expected=pins[filename];
  ok(expected && !seen.has(filename));
  seen.add(filename);
  let buf;
  if (dir==='--fetch') {
    const response = await fetch('https://raw.githubusercontent.com/'+path, {
      redirect:'error',signal:AbortSignal.timeout(20000),credentials:'omit'
    });
    if (!response.ok) throw Error('GitHub returned '+response.status+' for '+filename);
    buf = Buffer.from(await response.arrayBuffer());
  } else buf=readFileSync(join(dir,filename));
  equal(digest(buf),expected,'Source changed. Check '+filename);
  return new TextDecoder('utf-8',{fatal:true}).decode(buf);
}

async function build() {
  const pilotFiles = [1,2,3].map(i=>'serial_x86_64_final'+i+'.log');
  const raw = await Promise.all(pilotFiles.map(f=>load('historical/'+f,pilot+f)));
  const result={libarchive:{labels:['Run 1','Run 2','Run 3'],logs:pilotFiles.map(f=>pilot+f),rows:utilities(raw)}};
  for(const name of ['libjpeg-turbo','libxml2']){
    const dirs=refs.map(ref=>porter+ref+'/ports/'+name+'/logs/');
    const pairs=await Promise.all(refs.map(async(ref,i)=>{
      const get=f=>load('outside/'+ref.slice(0,7)+'/'+name+'/'+f,dirs[i]+f);
      return [await get('tests.log'),parseReport(await get('tests.junit.xml'))];
    }));
    const reports=pairs.map(p=>p[1]);
    const rows=releaseTests(pairs.map(p=>p[0]), reports);
    equal(gate(...reports).decision,'block');
    result[name]={labels:name==='libxml2'?['2.13.5','2.15.4']:['3.0.4','3.2.1'],logs:dirs.map(d=>d+'tests.log'),rows};
  }
  equal(seen.size,11);
  return result;
}
function verify(data) {
  const byName={};
  for(const [name,{labels,logs,rows}] of Object.entries(data)) {
    equal(logs.length,labels.length);
    const reports=labels.map((_,i)=>rows.filter(row=>row[2*i+1])
      .map(row=>({name:row[0],status:row[2*i+1]})));
    const first=gate(...reports.slice(0,2));
    equal(first.decision,'block');
    byName[name]=[first.beforePass,first.before,first.afterPass,first.after,first.blockers.length];
    if (name==='libarchive') {
      const next=gate(...reports);
      equal(first.blockers.map(b=>b.name).sort(),['bsdcpio_test_owner_parse','bsdunzip_test_not_exist']);
      equal([next.decision,next.required,next.retained,next.restored,next.rerunPass,next.rerun,next.allPass],
        ['pass',32,32,2,103,180,false]);
    } else if (name==='libjpeg-turbo') {
      const map=new Map(reports[1].map(o=>[o.name,o.status]));
      for (const b of first.blockers) {
        equal(b.right,null);
        ok(b.name.includes('-ifast-') && map.get(b.name.replace('-ifast-','-islow-'))==='PASS');
      }
    } else equal(first.blockers.map(b=>b.name),['qnx-target::testThreads']);
  }
  equal(byName,{libarchive:[4,180,30,180,2],'libjpeg-turbo':[590,590,662,664,8],libxml2:[7,8,7,22,1]});
}
const data = dir==='--check' ? (await import(destination)).default : await build();
verify(data);
const rendered = '// Generated from public QNX results by tools/port-review/history.mjs.\nexport default '+
  JSON.stringify(data).replaceAll('<','\\u003c')+';\n';
const expected='edb56082dbcc64f0d15394516fe46bb9cba09c335039546436ecdd0d310768bb';
if (allowWrite) {
  writeFileSync(destination,rendered);
  console.log('Review derived module SHA-256',digest(rendered));
} else {
  equal(digest(rendered),expected,'Verify the original reports before updating the case study.');
  equal(readFileSync(destination,'utf8'),rendered);
}
console.log(dir==='--check'?'Offline snapshot checked.':'11 original files matched. All derived rows and line references reproduced.');
console.log('libarchive 4 → 30 → 103 of 180, two restored. Missing passes by name · libjpeg-turbo 8 · libxml2 1.');
