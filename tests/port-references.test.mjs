import assert from 'node:assert/strict';
import { mkdtempSync, symlinkSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { checkReference } from '../ports/reference.mjs';
import { ports } from '../web/port-catalog.mjs';
import { references } from '../web/port-references.mjs';

test('recorded files refer to the same pinned commits as the application examples', () => {
  assert.equal(Object.keys(references).length,4);
  for (const port of ports) {
    const r=references[port.id];
    const base=port.sourceUrl.match(/^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[a-f0-9]{40}\//)[0];
    assert.equal(r.url,base+r.path);
    assert.equal(r.matches[0].id,port.id);
    assert.equal(r.label,port.consumer+' '+port.tag);
    assert.match(r.sha256,/^[a-f0-9]{64}$/);
    assert.match(r.blob,/^[a-f0-9]{40}$/);
    assert.throws(()=>checkReference(r,Buffer.from('')),/differs/);
  }
  assert.deepEqual(references.libpng.matches,[
    {id:'libpng',line:61,token:'png.h'},{id:'zlib',line:62,token:'zlib.h'},
  ]);
});

test('well formed source with different bytes or changed matching rules cannot reproduce a reference', () => {
  const bytes=Buffer.from('#include <zlib.h>\n');
  const r={path:'reader.c',url:'example',matches:[{id:'zlib',line:1,token:'zlib.h'}],
    blob:createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),
    sha256:createHash('sha256').update(bytes).digest('hex')};
  assert.equal(checkReference(r,bytes)[0].id,'zlib');
  assert.throws(()=>checkReference(r,Buffer.concat([bytes,Buffer.from('\n')])),/differs/);
  assert.throws(()=>checkReference({...r,matches:[]},bytes),/dependency results changed/);
  assert.throws(()=>checkReference({...r,blob:'0'.repeat(40)},bytes),/differs/);
});

test('CLI verification never silently skips checks when called through a linked checkout', {skip:process.platform==='win32'}, t => {
  const dir=mkdtempSync(join(tmpdir(),'hub-linked-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const root=join(dir,'checkout');
  symlinkSync(fileURLToPath(new URL('../',import.meta.url)),root,'dir');
  const log=join(root,'ports/sqlite/host.txt');
  for (const args of [
    ['check.mjs','sqlite','--verify',log,'--require','qnx-aarch64'],
    ['reference.mjs','sqlite',log],
  ]) {
    const result=spawnSync(process.execPath,[join(root,'ports',args[0]),...args.slice(1)],{encoding:'utf8'});
    assert.equal(result.status,1);
    assert.match(result.stderr,/Expected qnx-aarch64|file differs/);
  }
})
