import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {check,source,sha} from '../common.mjs';
import assert from 'node:assert/strict';
const dir=process.argv[2],bytes=f=>readFileSync(join(dir,f)),read=f=>bytes(f).toString('utf8');
const id=read('run-id').trim(),raw=read('run.txt'),h=HubTransport.header(raw);
assert.equal(h.nonce,id);
assert.equal(h.os,'QNX');assert.equal(h.cpu,'x86_64');
assert.equal(sha(bytes('transport.c')),source);
const events=HubTransport.extract(read('private.trace'),h);
const finished=new Date(read('finished-utc').trim()).toISOString();
const pack={schema:'hub-transport/1',id,backend:h.os,arch:h.cpu,source,binary:sha(bytes('probe.elf')),stdout:sha(raw),
  kev:sha(bytes('private.kev')),decoded:sha(bytes('private.trace')),filtered:sha(events),finished,exit:0,raw,events};
console.log('Selected '+events.split('\n').filter(Boolean).length+' trace records.');
await check(pack);
writeFileSync(join(dir,'replay.json'),JSON.stringify(pack,null,2)+'\n',{flag:'wx',mode:0o600});
