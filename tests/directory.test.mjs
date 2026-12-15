import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {directory, industries, problems, fitsWorkflow, references, projectListings, industryReports, previewListing} from '../web/directory.mjs';
import community from '../web/projects.json' with {type:'json'};
import {searchQuery} from '../web/icons.mjs';
import {subjects, technologies, tutorials} from '../web/qnx-resources.mjs';
import {reportTypes, reference, topicsPage, directorySuggestions} from '../web/directory-view.mjs';
import {createHub} from '../lib/hub.mjs';
import {compareFile} from '../web/source-checks.mjs';
import {digest} from '../web/repair-model.mjs';
import {rankProbes} from '../web/match.mjs';
import {pins} from '../tools/probe-matrix/sources.mjs';

test('each QNX industry has a distinct route, an exercise, a project, upstream reports and a workflow',()=>{
  assert.deepEqual(industries.map(f=>f.id),[
    'automotive','commercial-vehicles','defense','heavy-machinery',
    'industrial-automation','medical-devices','rail-systems','robotics'
  ]);
  const entries = directory([]);
  const {recipes}=createHub().catalog();
  for (const f of industries) {
    const matches=entries.filter(x=>x.fields.includes(f));
    assert.equal(f.source, 'https://qnx.software/en/industries/'+f.id);
    assert.equal(f.url,'#industry/'+f.id);
    assert.ok(f.question.endsWith('?'));
    assert.equal(f.start.length,3);
    assert.ok(matches.some(x=>x.source && x.type==='Projects'),f.id);
    assert.ok(matches.some(x=>x.type==='Issues' && x.state==='open'),f.id);
    const [report,question]=industryReports[f.id];
    assert.ok(matches.some(x=>x.type==='Issues' && x.id===report),f.id);
    assert.ok(question.endsWith('?'));
    assert.ok(matches.some(x=>x.files?.length),f.id);
    assert.ok(recipes.some(r=>fitsWorkflow(r,f)),f.id);
  }
  for (const p of problems) {
    assert.ok(entries.some(x=>x.issues.includes(p)),p.id);
    assert.ok(recipes.some(r=>fitsWorkflow(r,undefined,p)),p.id);
  }
});

test('linked projects, reports and lessons cannot supply a Hub target result',()=>{
  const items = directory([]);
  const refs = items.filter(x=>x.source);
  assert.equal(refs.length, references.length);
  assert.equal(new Set(items.map(x=>x.id)).size,items.length);
  assert.equal(new Set(refs.map(x=>x.source)).size,refs.length);
  for (const x of refs) {
    assert.equal(x.url,'#reference/'+x.id);
    assert.match(x.source,/^https:\/\//);
    assert.ok(!x.native && !x.host && !x.qemu && !x.browser,x.name);
    if (x.topics) continue;
    assert.ok(x.fields.length && x.issues.length && (x.related || x.revision),x.id);
    if (x.source.includes('/tree/')) assert.match(x.source,/\/tree\/[a-f0-9]{40}$/);
  }
  const reports=refs.filter(x=>x.state);
  assert.deepEqual(reportTypes.map(r=>reports.filter(x=>r.match(x)).length),[5,2,3]);
  for (const x of reports) {
    assert.equal(reportTypes.filter(r=>r.match(x)).length,1);
    assert.match(x.source,/github\.com\/(qnx|qnx-ports)\/.+\/(issues|pull)\/\d+$/);
    assert.ok(x.author && x.label.includes('Dec 15, 2026'));
    if(x.relationship==='Tested change') assert.match(x.source,/\/pull\/(13|3|4)$/);
  }
  assert.match(reference(items.find(x=>x.id==='praxis'),items,String),/does not test the linked project/);
});

test('a project listing can link to a revision, never supply its own verification',()=>{
  const sample=community[0];
  const {exercise,...listing}=sample;
  const [project]=projectListings([listing]);
  assert.equal(project.source,'https://github.com/'+listing.repository+'/tree/'+listing.revision);
  assert.equal(project.kind,'Projects');
  assert.equal(project.related,undefined);
  assert.equal(project.native,undefined);
  for(const invalid of [{id:'cleanup'},{id:'bedside'},{name:''},{description:'<span>bad</span>'},
    {revision:'HEAD'},{repository:'../fake/project'},{repository:'name/..'},{exercise:'made-up'},
    {industries:['unlisted']},{problems:['target','target']},{problems:[]},
    {relationship:'Direct comparison'},{source:'https://example.org'},{native:true},{qemu:true}]){
    assert.throws(()=>projectListings([{...listing,...invalid}]),/projects.json/);
  }
  assert.throws(()=>projectListings([sample,{...sample,id:'another-id'}]),/already listed/);
  assert.throws(()=>projectListings([sample,sample]),/unique/);
  assert.throws(()=>previewListing(sample,directory([])),/already/);
  const preview=previewListing({...sample,revision:'b'.repeat(40),id:'example',repository:'sample/demo'},directory([]));
  assert.deepEqual(preview.files,[]);
  assert.ok(preview.preview && !preview.native && preview.fields.length && preview.issues.length);
});

test('a reviewer can prepare a new catalogue without overwriting files',t=>{
  const dir=mkdtempSync(join(tmpdir(),'qnx-project-review-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const input=join(dir,'project.json'),output=join(dir,'catalogue.json');
  const script=fileURLToPath(new URL('../scripts/check-listing.mjs',import.meta.url));
  const inspect=()=>spawnSync(process.execPath,[script,input,output],{cwd:dir,encoding:'utf8'});
  const row={...community[0],id:'example',repository:'sample/example'};
  writeFileSync(input,JSON.stringify(row));
  const result=inspect();
  assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(result.stdout).name,row.name);
  const expected=community.concat([row]);
  assert.deepEqual(JSON.parse(readFileSync(output)),expected);
  assert.equal(inspect().status,2);
  writeFileSync(input,JSON.stringify({...row,native:true}));
  assert.match(inspect().stderr,/unexpected field/);
  assert.deepEqual(JSON.parse(readFileSync(output)),expected);
});

test('public file links point to exact source lines. Only Hub probes have timing results',()=>{
  const items=directory([]),{recipes}=createHub().catalog();
  const projects=items.filter(e=>e.files?.length);
  assert.equal(projects.length,18);
  assert.deepEqual(projects.flatMap(p=>p.files),pins);
  for(const item of projects){
    const page=reference(item,items,String,recipes);
    assert.match(page,/We did not run this application/);
    assert.ok(!item.qemu && !item.native && !item.host);
    for(const pin of item.files){
      assert.equal(pin.revision,item.revision);
      assert.equal(pin.steps.length,pin.examples.length);
      assert.ok(page.includes(pin.sha256));
      for(const {api,line} of pin.examples){
        assert.ok(page.includes('/blob/'+pin.revision+'/'+pin.path+'#L'+line));
        assert.ok(page.includes(api));
      }
    }
  }
  const daemon=projects.find(x=>x.id==='ros-graph');
  const [first]=rankProbes(new Set(daemon.files[0].steps),recipes);
  assert.equal(first.id,'message-reply');
  assert.deepEqual(first.steps,['ipc']);
  assert.deepEqual(daemon.files[0].steps,['shm','ipc']);
});

test('comparing copies distinguishes an exact source match, an unchanged probe set and a changed set',async()=>{
  const bytes=s=>new TextEncoder().encode(s);
  const initial=bytes('shm_open(); MsgReply();');
  const pin={path:'example.c',steps:['shm','ipc'],sha256:await digest(initial)};
  const same=await compareFile(pin,initial);
  assert.equal(same.same,true);
  assert.deepEqual(same.kept,pin.steps);
  const comment=await compareFile(pin,bytes('/* MsgSendPulse(); */ shm_open(); MsgReply();'));
  assert.equal(comment.same,false);
  assert.deepEqual(comment.kept,pin.steps);
  assert.deepEqual(comment.added,[]);
  const edit=await compareFile(pin,bytes('ClockCycles(); MsgReply();'));
  assert.deepEqual(edit.kept,['ipc']);
  assert.deepEqual(edit.removed,['shm']);
  assert.deepEqual(edit.added,['clock']);
  const empty=await compareFile(pin,bytes('/* MsgReply(); */'));
  assert.deepEqual(empty.steps,[]);
  assert.deepEqual(empty.removed,pin.steps);
  await assert.rejects(compareFile(pin,new Uint8Array(1048577)),/1 MiB/);
  await assert.rejects(compareFile(pin,new Uint8Array([0])),/NUL/);
});

test('each industry is reachable through ordinary search terms and issue filters',()=>{
  const phrases=['Digital cockpit','Fleet management','Defence','Heavy equipment','Factory',
    'Medical device','Railroad','Mobile robots'];
  for(const [i,f] of industries.entries()){
    const url=phrase=>directorySuggestions(searchQuery(phrase))[0]?.url;
    assert.equal(url(f.name),f.url);
    assert.equal(url(phrases[i]+' projects'),f.url+'?type=Projects');
    assert.equal(url(phrases[i]+' open issues'),f.url+'?type=Issues&report=open');
    assert.equal(url(phrases[i]+' PRs'),f.url+'?type=Issues&report=pull');
    assert.equal(url('Open issues in '+f.name),url(f.name+' open issues'));
    assert.equal(url('PRs for '+f.name),url(phrases[i]+' PRs'));
    assert.equal(url('QNX 8.0 projects for '+f.name),f.url+'?type=Projects');
    assert.equal(url('Workflows for '+f.name),f.url+'?type=Workflows');
    assert.equal(url('Codelabs on '+f.name),f.url+'?type=Guides');
    assert.equal(directorySuggestions(searchQuery('open issues'),f)[0].url,url(f.name+' open issues'));
    const other=industries[(i+1)%industries.length];
    assert.equal(directorySuggestions(searchQuery('tests for '+other.name),f)[0].url,other.url+'?type=Tests');
  }
  assert.equal(directorySuggestions(searchQuery('open issues'))[0].url,'#registry?type=Issues&report=open');
  for(const query of ['Bus','arm','display','platform','PR #13','rail issues #7','driver.c','clock-check@1.0.0']){
    assert.deepEqual(directorySuggestions(searchQuery(query)),[]);
  }
});

test('official topic and technology links preserve catalogue distinctions',()=>{
  assert.equal(tutorials.length,20);
  assert.equal(subjects.length,8);
  assert.equal(new Set(subjects.map(s=>s.id)).size,8);
  assert.equal(technologies.length,7);
  const page=topicsPage();
  for (const {links} of technologies) for(const {url} of links){
    assert.ok(page.includes('href="'+url+'"'));
    assert.ok(url.startsWith('https://qnx.software/en/software/'));
  }
  for (const topic of subjects) {
    assert.ok(page.includes('#registry?type=Guides&topic='+topic.id));
    assert.equal(tutorials.filter(t=>t.topics.includes(topic.name)).length,topic.count);
  }
  for (const t of tutorials) {
    assert.ok(t.author && t.topics.length && t.level);
    assert.ok(t.source.startsWith('https://qnx.github.io/codelabs/'));
    assert.ok(t.sectors.filter(Boolean).every(id=>industries.some(f=>f.id===id)));
    assert.ok(t.tags.filter(Boolean).every(id=>problems.some(p=>p.id===id)));
  }
});
