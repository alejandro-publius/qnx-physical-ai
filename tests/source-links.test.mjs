import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceGraph,dependentFiles} from '../web/source-graph.mjs';
import {openFolder,cockpitFiles,readMapNote} from '../web/project-model.mjs';
import {inspectPublicFile} from '../tools/probe-matrix/sources.mjs';

test('a missing path can point to a possible file without adding it as a dependency',()=>{
  const graph=sourceGraph({
    'cluster.c':'#include "../common/cpu.h"\n#include "device.h"\n#include <stdio.h>\n#include <shared.h>',
    'cpu.h':'', 'a/device.h':'','b/device.h':'','b/shared.h':'', 'c/shared.h':''
  });
  const entry=graph.get('cluster.c');
  assert.deepEqual(entry.unresolved,[
    {name:'../common/cpu.h',line:1,possible:'cpu.h',ambiguous:false},
    {name:'device.h',line:2,possible:null,ambiguous:true},
    {name:'shared.h',line:4,possible:null,ambiguous:true}
  ]);
  assert.deepEqual(entry.headers,[]);
  assert.deepEqual(dependentFiles([graph],['cpu.h']),[]);
});

test('named resources link only matching literal names in the same namespace',()=>{
  const g=sourceGraph({
    'dashboard.cpp':'name_open("speed", 0);\nname_open("speed2", 0); name_open("speed", 0);\nshm_open("speed",O_RDWR,0);\nopen("/dev/can0", 2);',
    'sensor.c':'name_attach(NULL, "speed", 0);\nresmgr_attach(d, &attr, "/dev/can0",0,0,0,0,0);',
    'recorder.c':'mq_open("speed",O_RDONLY);\nshm_open("speed",O_RDONLY,0);',
    'monitor.c':'name_open(endpoint, 0); open("/tmp/log",0); name_attach(NULL,"speed" SUFFIX,0);',
    'other.c':'name_attach(NULL, "speed2",0);'
  });
  const d=g.get('dashboard.cpp');
  assert.deepEqual(d.resources.map(r=>[r.name,r.kind,r.line,r.sites.map(s=>s.path)]),[
    ['speed','Service',1,['dashboard.cpp','sensor.c']],
    ['speed2','Service',2,['dashboard.cpp','other.c']],
    ['speed','Shared memory',3,['dashboard.cpp','recorder.c']],
    ['/dev/can0','Device',4,['dashboard.cpp','sensor.c']]
  ]);
  assert.equal(g.get('sensor.c').resources[0].role,'Provider');
  assert.equal(g.get('monitor.c').resources.length,0);
  assert.deepEqual(dependentFiles([g],['sensor.c']),[]);
});

test('skip comments, disabled calls and duplicate names while preserving C++ physical line numbers',async()=>{
  const text=[
    'auto raw = R"tag(name_open("bad",0);)tag";',
    '/* name_attach(NULL,"bad",0); */',
    ' #if 0','name_open("bad",0);','#if 1','MsgSendPulse(0,0,0,0);','#endif','#else',
    'name_open(/* macro */path,0);','name_open("traffic",0);','#endif',
    'screen_post_window(win,buf,1,rect,0);','MsgDeliverEvent(0,&event);','ThreadCtl_r(0,0);',
    'fake.name_open("other",0);','#if 1','sched_yield();','#else','shm_open("bad",0,0);','#endif'
  ].join('\r\n');
  const inputs=[new File([text],'map.hh'),new File(['#include "map.hh"'],'main.ipp'),new File(['x'],'notes.txt')];
  const {project}=await openFolder(inputs,{}, {forceSource:true});
  const snap=project.cases[0],entry=snap.graph.get('map.hh');
  assert.equal(snap.skipped,1);
  assert.deepEqual(entry.calls.map(h=>[h.api,h.line]),[['name_open',9],['screen_post_window',12],['MsgDeliverEvent',13],['ThreadCtl_r',14],['sched_yield',17]]);
  assert.deepEqual(entry.resources.map(r=>[r.name,r.line]),[['traffic',10]]);
  assert.equal(snap.scan.hits.length,0);
  assert.deepEqual(entry.usedBy,[{path:'main.ipp',line:1,exact:true}]);
});

test('a cockpit map can point into either layout but carries no source or target result',async()=>{
  assert.equal(cockpitFiles.length,9);
  for(const after of [false,true]){
    const files=cockpitFiles.map(p=>[after?p.folder+'/'+p.path:p.path,p.sha256]);
    const note={schema:'qnx-hub.source-map/1',files,path:after?'brake/brake.c':'brake.c',line:236};
    assert.deepEqual(readMapNote(note).upstream.files,cockpitFiles);
    note.files[0][1]='0'.repeat(64);
    assert.equal(readMapNote(note).upstream,null);
  }
  const request={sha256:cockpitFiles[0].sha256};
  await assert.rejects(inspectPublicFile(request,async()=>Buffer.from('other code')),/Could not fetch and verify/);
  const wrong=await openFolder(cockpitFiles.map(p=>new File(['other code'],p.path)),{},{forceSource:true});
  assert.equal(wrong.project.cases.length,1);
});
