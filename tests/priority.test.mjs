import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {hubServer} from '../lib/server.mjs';
import {priorityPage} from '../lib/priority.mjs';
import {pulsePage} from '../lib/pulse.mjs';
import {C_SOURCE,pulseLab,pulseReport,enumerateFive,explore,testLab} from '../runtime/priority/hub-priority.mjs';
const file=name=>readFileSync(new URL('../runtime/priority/'+name,import.meta.url),'utf8');
const lab=pulseLab(),report=pulseReport(lab),matrix=JSON.parse(file('expected.json'));
const recorded=file('host-all.txt');

test('two independent models agree with all 32 profiles and the tag allocation graph',()=>{
  const ref=testLab(lab,report,enumerateFive,explore);
  assert.deepEqual(ref.matrix.map(({paired,reordered,...rest})=>rest),matrix);
  assert.deepEqual(ref.totals,[640512,449432,2584,1908,0]);
  assert.equal(ref.rejected,253);
});
test('C runner on the host matches all 60 checks and 96 summaries byte for byte',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'priority-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  writeFileSync(join(cwd,'test.c'),C_SOURCE);
  const opts={cwd,encoding:'utf8',timeout:60000};
  execFileSync('cc',['-std=c11','-Wall','-Wextra','-Werror','-O2','test.c','-o','test'],opts);
  const all=execFileSync('./test',['--all'],opts);
  assert.equal(all,recorded);
  assert.equal(report.verify(all,matrix).summaries,96);
  assert.equal(report.verify(execFileSync('./test',[],opts),matrix).checks,60);
  assert.equal(spawnSync('./test',['--typo'],opts).status,2);
  assert.throws(()=>report.verify(all.replace('K 12211 cycle 15 1','K 12211 cycle 15 2'),matrix),/line 23/);
  assert.throws(()=>report.verify(all.replace('P 12211 check','P 12211 cycle'),matrix),/Priority profile/);
});
test('HTTP handler returns the signed page only for same-origin requests',async()=>{
  const server=hubServer();
  const request=origin=>new Promise(resolve=>{
    const headers={}, req={url:'/priority.html',method:'GET',headers:{host:'127.0.0.1:5555',origin},socket:{localPort:5555}};
    let status;
    const res={setHeader(k,v){headers[k]=v},writeHead(s,h){status=s;Object.assign(headers,h)},end(body){resolve({status,body,headers})}};
    server.emit('request',req,res);
  });
  const good=await request('http://127.0.0.1:5555'), page=priorityPage(true);
  assert.equal(good.status,200);
  assert.equal(good.body,page.html);
  assert.equal(good.headers['Content-Security-Policy'],page.policy);
  assert.equal((await request('https://other.invalid')).status,403);
  assert.match(pulsePage(true).html,/href="\/priority.html"/);
  assert.doesNotMatch(pulsePage(false).html,/href="\/priority.html"/);
});
test('offline controls preserve the case, select a valid alert and reject a corrupted return',async()=>{
  const {html,policy}=priorityPage(false);
  const get=tag=>html.split('<'+tag+'>')[1].split('</'+tag+'>')[0];
  for(const tag of ['script','style']){
    assert.ok(policy.includes(createHash('sha256').update(get(tag)).digest('base64')));
  }
  const elements={};
  for(const match of html.split('<script>')[0].matchAll(/\bid="([^"]+)"/g)){
    const id=match[1];
    assert.ok(!elements[id]);
    elements[id]={attrs:{},parentElement:{parentElement:{dataset:{}}},setAttribute(k,v){this.attrs[k]=v},
      querySelector(q){return elements[q.slice(1)]}};
  }
  const el=elements;
  runInNewContext(get('script'),{document:{getElementById:id=>el[id]}});
  assert.equal(el.decision.textContent,'False alert');
  const old=el.raw.textContent;
  el.apply.onclick();assert.equal(el.step.value,'15');
  assert.equal(el.decision.textContent,'Correctly quiet');
  assert.notEqual(el.raw.textContent,old);
  el.valid.onclick();assert.equal(el.step.value,'19');assert.equal(el.decision.textContent,'Valid alert');
  for(let c=0;c<4;c++){
    el.sample.value=c;el.sample.onchange();
    for(const profile of matrix){
      for(let j=0;j<5;j++){
        const button=el['request'+(j+1)];
        if((button.attrs['aria-pressed']==='true')!==(profile.prio[j]==='2'))button.onclick();
      }
      for(let r=0;r<3;r++){
        el.policy.value=r;el.policy.onchange();
        assert.ok(recorded.includes('\n'+el.raw.textContent+'\n'));
        assert.equal(el.profileErrors.textContent,profile.extra[r].toLocaleString('en-US'));
        for(let k=1;k<=20;k++){
          el.step.value=k;el.step.oninput();
          assert.equal((el.tracks.innerHTML.match(/class="pointer/g)||[]).length,5);
          assert.doesNotMatch(el.tracks.innerHTML+el.detail.textContent,/NaN|undefined/);
        }
        el.valid.onclick();assert.equal(el.decision.textContent,'Valid alert');
      }
    }
  }
  el.capture.files=[{text:async()=>recorded,size:recorded.length}];await el.capture.onchange();
  assert.match(el.checked.textContent,/Matched 60 checks and 96 summaries/);
  el.capture.files=[{text:async()=>recorded.slice(0,-5),size:recorded.length}];await el.capture.onchange();
  assert.match(el.checked.textContent,/rejected/);
});
