import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {comparisons,readCopy,reproduce,repeatComparison} from '../lib/reproduce.mjs';
import {editorLink,extensionZip} from '../lib/companion.mjs';
import {checkReturn,devices,callerImpact,monitorFrames,editorIndex,editorMatch,openFolder,
  changedPaths,verifyPair,lcd,lib,beds,snapshot,reproductionKit,mapNote,readMapNote,compareMap} from '../web/project-model.mjs';
import {indexes,packageFacts} from '../scripts/package-index.mjs';
import index from '../web/package-index.json' with {type:'json'};
import {packages,packageComparison,packageNote,findPackages} from '../web/packages.mjs';
import {sourceGraph,dependentFiles} from '../web/source-graph.mjs';
import {inspectPublicFile,pins} from '../tools/probe-matrix/sources.mjs';

const sha=v=>createHash('sha256').update(v).digest('hex');
const data=await comparisons();
const {display,phila}=data;
const directory=files=>Object.entries(files).map(([path,text])=>
  Object.assign(new File([text],path.split('/').at(-1)),{webkitRelativePath:'project/'+path}));

test('alarm decision changes on disconnection and on the third missed period only',async()=>{
  await verifyPair(phila);
  assert.equal(changedPaths(phila).length,4);
  for(const silence of [true,false]) {
    const [before,after]=phila.cases.map(c=>monitorFrames(c.rows,silence));
    const at=silence?3:2;
    assert.deepEqual(before.slice(0,at),after.slice(0,at));
    assert.deepEqual(before[at].events,['technical','clear']);
    assert.deepEqual(after[at].events,['technical']);
    assert.equal(after[at].ms,silence?4000:2000);
    assert.equal(after[at-1].ms,silence?3999:1000);
    assert.equal(before[at].alarm,false);
    assert.equal(before[at].pass,false);
    assert.ok(after.every(x=>x.pass));
    assert.equal(after[4].alarm,false);
    assert.equal(after[4].fault,false);
  }
  assert.throws(()=>monitorFrames(phila.cases[1].rows.slice(1)),/Missing/);
  const edited=structuredClone(phila);
  edited.driver+='\n';
  await assert.rejects(()=>verifyPair(edited),/C test changed/);
});

test('two QNX recordings distinguish a caller exit from the replacement bus read',async()=>{
  await verifyPair(display);
  assert.equal(Object.keys(display.cases[0].files).length,11);
  for(const side of [0,1]){
    const failed=devices(display,side,1);
    assert.equal(failed.length,7);
    assert.ok(devices(display,side,0).every(x=>x.pass && !x.exit && x.next===73));
    for(const id of [2,4]) {
      const r=failed.find(a=>a.id===id);
      assert.equal(r.cleanup,side?-4:0);
      assert.equal(r.exit,side);
      assert.equal(r.next,side?73:0);
      assert.equal(r.pass,!!side);
    }
  }
  const edited=structuredClone(display);
  edited.cases[1].files[lcd]+=' ';
  await assert.rejects(()=>verifyPair(edited),/sources no longer match/);
});

test('the library fixes restore the next read, four callers still return false success',async()=>{
  const rows=callerImpact(display,lib,1);
  assert.equal(rows.filter(x=>x.affected).length,7);
  assert.deepEqual(rows.filter(x=>!x.outcomes[1].pass).map(x=>x.id),[2,4,7,8]);
  assert.ok(rows.every(x=>x.outcomes[1].cleanup===-4 && x.outcomes[1].next===73));
  assert.deepEqual(rows.find(x=>x.path===lcd).outcomes.map(d=>d.exit),[0,0,1]);
  assert.deepEqual(callerImpact(display,lcd,0).filter(x=>x.affected).map(x=>x.id),[2]);
  assert.ok(callerImpact(display,lcd,0).every(x=>x.outcomes.every(d=>d.exit===0 && d.pass)));
  const edited=structuredClone(display);
  edited.libraryOnly.rows.pop();
  await assert.rejects(()=>verifyPair(edited),/Incomplete/);
});

for(const project of [phila,display]){
  test(project.id+' builds both host versions with pinned inputs and checks the raw output',async()=>{
    const result=await reproduce(project.id);
    assert.deepEqual(checkReturn(project,result),[true,true]);
    assert.equal(result.target,'host');
    result.cases[0].rows[0]+=' ';
    assert.deepEqual(checkReturn(project,result),[false,true]);
    result.cases.reverse();
    assert.throws(()=>checkReturn(project,result),/Wrong version/);
    result.target='QNX';
    assert.throws(()=>checkReturn(project,result),/another test/);
  });
  test(project.id+' matches exact input copies only, even if the folder has unrelated files',async()=>{
    for(const [side,c] of project.cases.entries()){
      const files=directory({...c.files,'other.c':'int other;','README.md':'unrelated'});
      const result=await openFolder(files,data);
      assert.equal(result.project,project);
      assert.equal(result.side,side);
      assert.equal(result.count,Object.keys(c.files).length);
      const altered=await openFolder(directory({...c.files,[Object.keys(c.files)[0]]:'// modified'}),data);
      assert.equal(altered.project.id,'local');
      assert.equal(altered.project.cases[0].rows,undefined);
      assert.equal(snapshot(project,side).type,'application/zip');
    }
  });
}

test('server comparison accepts only preset IDs and a deliberate fetch flag',async()=>{
  for(const body of [{project:'x'},{project:'display',folder:'/tmp'},{project:'phila',fetch:'true'},
      {project:'display',url:'https://example.org'},null]){
    await assert.rejects(()=>repeatComparison(body),/supported test/);
  }
  const path=fileURLToPath(new URL('../tools/reproduce/phila/before/',import.meta.url));
  assert.equal(readCopy(structuredClone(phila),path),0);
  assert.throws(()=>readCopy(structuredClone(display),path),/regular source/);
  await assert.rejects(()=>reproduce('display',{upstream:true,folder:path}),/supported project/);
});

test('public source inspection accepts only catalogued pins and rejects altered bytes before returning text',async()=>{
  let calls=0;
  const read=async pin=>{calls++;assert.equal(pin,pins[0]);return Buffer.from('modified');};
  for(const body of [null,{url:'https://example.org'},{sha256:'00'},{sha256:pins[0].sha256,path:'other.c'}])
    await assert.rejects(()=>inspectPublicFile(body,read),/public source index/);
  assert.equal(calls,0);
  await assert.rejects(()=>inspectPublicFile({sha256:pins[0].sha256},read),/fetch and verify/);
  assert.equal(calls,1);
});

test('custom code stays source-only and its line numbers exclude comments',async()=>{
  const files=directory({'x.c':'// MsgSend()\nvoid f(void) { MsgSendPulse(c, 0, 0, 0); }\n',
    '.git/test.c':'MsgSend();','ignored/README':'x'});
  const {project}=await openFolder(files,data);
  assert.deepEqual(Object.keys(project.cases[0].files),['x.c']);
  assert.equal(project.cases[0].scan.hits[0].line,2);
  assert.equal(project.cases[0].scan.hits[0].step,'pulse');
  await assert.rejects(()=>openFolder([...files,files[0]],data),/Duplicate/);
  await assert.rejects(()=>openFolder(directory({'../x.c':'x'}),data),/Invalid project/);
  await assert.rejects(()=>openFolder(directory({'x.c':'\0'}),data),/UTF-8/);
  await assert.rejects(()=>openFolder(directory({'x.c':'x'.repeat(1048577)}),data),/1 MiB/);
  await assert.rejects(()=>openFolder(directory(Object.fromEntries(Array.from({length:101},(_,i)=>[i+'.c','']))),data),/100 files/);
});

test('source only map follows includes, tolerates cycles and skips ambiguous headers',async()=>{
  const graph=sourceGraph({
    'src/main.c':'#include "client.h"\n#include <ambiguous.h>\n// dispatch_block();\nint send(void){return devctl(fd,req,data,size,0);}',
    'include/client.h':'#include "bus.h"\n#include <curl/curl.h>\n#if 0\n#include "blocked.h"\n#endif',
    'include/bus.h':'#include "client.h"\n#include "../src/ambiguous.h"',
    'src/ambiguous.h':'','inc/ambiguous.h':'','blocked.h':'',
    'other.h':'/* #include "client.h" */\nconst char *q = "resmgr_attach()";'
  });
  assert.deepEqual(graph.get('src/main.c').calls,[{api:'devctl',step:'device',line:4}]);
  assert.deepEqual(graph.get('other.h').calls,[]);
  assert.deepEqual(graph.get('src/main.c').headers,[{path:'include/client.h',line:1,exact:false}]);
  assert.equal(graph.get('src/main.c').omitted,1);
  assert.equal(graph.get('include/client.h').libraries[0].packageName,'libcurl');
  assert.equal(graph.get('include/client.h').headers.length,1);
  assert.equal(graph.get('include/bus.h').headers[1].exact,true);
  const after=sourceGraph({'next.c':'#include "bus.h"','include/bus.h':''});
  assert.deepEqual(dependentFiles([graph,after],['include/bus.h']),['include/client.h','next.c','src/main.c']);
  const {project}=await openFolder(directory({'sample.c':'int run(){dispatch_handler(ctp); return 0;}'}),data);
  assert.equal(project.cases[0].scan.hits.length,0,'source map cannot grant a probe match');
  assert.equal(project.cases[0].graph.get('sample.c').calls[0].step,'service');
});

test('a shared map opens one line only for an identical set of files and carries no code',async()=>{
  const files={'src/main.c':'#include "panel.h"\nint read_panel(){ return unique_value; }','src/panel.h':'#define unique_value 75'};
  const load=async input=>(await openFolder(directory(input),data)).project.cases[0];
  const note=mapNote(await load(files),'src/main.c',2);
  assert.ok(!JSON.stringify(note).includes('unique_value'));
  const handoff=readMapNote(JSON.parse(JSON.stringify(note)));
  assert.equal(handoff.upstream,null);
  const same=await load(Object.fromEntries(Object.entries(files).reverse()));
  assert.equal(compareMap(same,handoff.note).exact,true);
  const other=await load({'src/main.c':files['src/main.c']+' ','panel.h':'// moved'});
  assert.deepEqual(compareMap(other,note),{exact:false,changed:['src/main.c'],missing:['src/panel.h'],added:['panel.h']});
  assert.throws(()=>compareMap(same,{...note,line:10}),/outside/);
  for(const bad of [null,{...note,url:'https://example.org/'},{...note,line:0},{...note,path:'main.c'},
    {...note,files:[...note.files,...note.files]},{...note,path:'../x.c',files:[['../x.c',sha('')]]}])
    assert.throws(()=>readMapNote(bad),/source map/);
  const pin=pins[0];
  const publicNote={...note,path:pin.path,files:[[pin.path,pin.sha256]]};
  assert.equal(readMapNote(publicNote).upstream.name,pin.project);
  assert.equal(readMapNote({...publicNote,files:[[pin.path,sha('other')]]}).upstream,null);
  assert.equal(readMapNote({...publicNote,files:[...publicNote.files,...note.files]}).upstream,null);
});

test('editor focus matches full relative path and source, tolerates shared files, refuses dirty buffers',async()=>{
  const table=await editorIndex(display);
  const focus={path:sha(lcd),source:sha(display.cases[0].files[lcd]),line:66,dirty:false};
  assert.deepEqual(editorMatch(table,focus,1),{path:lcd,line:66,side:0});
  assert.match(editorMatch(table,{...focus,path:sha('lcd-1602.c')},0).message,/Outside/);
  assert.match(editorMatch(table,{...focus,dirty:true},0).message,/no matching run/);
  assert.match(editorMatch(table,{...focus,source:sha('different')},0).message,/no matching run/);
  const path=Object.keys(display.cases[1].files).find(p=>!changedPaths(display).includes(p));
  assert.ok(path);
  assert.equal(editorMatch(table,{...focus,path:sha(path),source:sha(display.cases[0].files[path])},1).side,1);
});

test('a single editor publishes fingerprints only, disconnects when stale and cannot reuse a stopped pairing',()=>{
  let time=1000;
  const link=editorLink(()=>time);
  const pair=()=>link.control({action:'pair'},4217).code.split('-')[1];
  const code=pair(),read=()=>link.control({action:'read',code});
  assert.match(code,/^[a-f0-9]{32}$/);
  assert.equal(read().connected,false);
  const focus={path:sha(lib),source:sha(display.cases[0].files[lib]),line:291,dirty:false};
  for(const bad of [{path:lib},{raw:'unexpected'},{line:1.5},{line:0},{dirty:'true'},{source:'a'}])
    assert.throws(()=>link.receive(code,{focus:{...focus,...bad}}),/Expected/);
  link.receive(code,{focus});
  assert.deepEqual(read(),{connected:true,focus});
  time+=10000;
  assert.deepEqual(read(),{connected:false,focus:null});
  link.control({action:'stop',code});
  assert.throws(()=>link.receive(code,{focus}),/again/);
  const second=pair(),third=pair();
  assert.throws(()=>link.receive(second,{focus}),/again/);
  time+=120000;
  assert.throws(()=>link.receive(third,{focus}),/again/);
});

test('the companion and the monitor test download carry the installed files and license',async()=>{
  const vsix=await extensionZip();
  assert.equal(vsix.subarray(0,2).toString(),'PK');
  for(const p of ['extension.cjs','package.json','README.md'])
    assert.ok(vsix.includes(readFileSync(new URL('../tools/companion/'+p,import.meta.url))));
  assert.ok(vsix.includes(Buffer.from('[Content_Types].xml')));
  const archive=Buffer.from(await reproductionKit(phila,data.kit).arrayBuffer());
  assert.ok(archive.includes(Buffer.from(phila.license)));
  assert.ok(archive.includes(Buffer.from(phila.cases[1].files[beds])));
});

test('catalog preserves each QNX target, source digest and recipe revision once',()=>{
  assert.equal(packages.length,2417);
  assert.equal(index.sources.length,indexes.length);
  for(const [i,source] of index.sources.entries()) {
    assert.equal(source.url,indexes[i].url);
    assert.match(source.sha256,/^[0-9a-f]{64}$/);
    assert.equal(index.rows.flatMap(r=>r[4]).filter(([id])=>id===i).length,source.count);
  }
  assert.equal(index.sources.reduce((n,s)=>n+s.count,0),6947);
  assert.ok(index.rows.every(r=>r[4].every(([i,c])=>index.sources[i] && (c===-1 || /^[a-f0-9]{40}$/.test(index.commits[c])))));
  assert.throws(()=>packageFacts(Buffer.from('bad'),'x86_64'));
  assert.equal(findPackages('libcurl')[0],'libcurl');
  assert.ok(findPackages('curl 8.23.0').includes('libcurl'));
  const [before,after]=packageComparison('libcurl','x86_64');
  assert.equal(before.rows[0].recipe,null);
  assert.match(after.rows[0].recipe,/qnx-ports\/aports\/blob\/[0-9a-f]{40}\/core\/curl\/APKBUILD$/);
  assert.equal(packageComparison('libpng','aarch64')[0].versions,'1.6.50-r2');
  assert.equal(packageComparison('libpng','x86_64')[0].versions,'1.6.50-r1');
  assert.equal(packageComparison('libpng','x86_64')[1].rows.length,0);
  assert.throws(()=>packageComparison('libpng','unknown'),/Unknown/);
  const note=packageNote('libpng','aarch64');
  assert.match(note,/No listing/);
  assert.equal(note.match(/SHA-256/g).length,4);
  assert.doesNotMatch(note,/x86_64/);
});
