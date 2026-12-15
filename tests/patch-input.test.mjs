import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';
import {inputs} from '../twins/bench/i2c/matrix.mjs';
import {file,keys} from '../twins/bench/i2c/selection/plan.mjs';
import {diff,withRevision} from '../twins/bench/i2c/recovery/apps.mjs';

const paths=src=>Object.fromEntries(keys.map(k=>[file(k),src[k]]));
const {sources}=inputs();
const base=Object.freeze(paths(sources)),path=file('upstream.c');
const apply=patch=>applySampleDiff(base,patch);
const report=diff(1),retry=diff(32);
const blob=text=>createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0'+text).digest('hex');

test('Patching the 64 recovery combinations in memory matches Git byte for byte',()=>{
  assert.throws(()=>apply(diff(0)),/Patch must be/);
  for(let mask=0;mask<64;mask++){
    const tree=mask?apply(diff(mask)):base;
    withRevision(mask,(_,src)=>assert.deepEqual(tree,paths(src),'revision '+mask));
  }
  assert.deepEqual(base,paths(sources));
  assert.ok(!apply(diff(2))[file('program2.c')].endsWith('\n'));
});

test('Pinned PR #13, the I²C portion of PR #3 and subsequent sensor changes reproduce the exact source',()=>{
  // GitHub PR #13 at 8461cdf036aaba8b6d9c20709539ba4af7542e61 on 4d3db29.
  assert.equal(blob(base[path]),'649edff939997baffec5324f7068b7a55e2a32e5');
  assert.equal(blob(apply(report)[path]),'bc7e2614fe2741c94d1ef54f446a57e9bf77cd86');
  const i2c=retry.replace('+51,7 @@','+51,7 @@ int open_smbus_fd(unsigned bus_number)')
    .replace('+73,10 @@','+73,10 @@ int close_smbus_fd(unsigned bus_number)');
  assert.equal(apply(i2c)[path],sources['pr3.c']);
  // The full upstream PR #3 includes an SPI path outside the I²C fixture.
  assert.throws(()=>apply(i2c+retry.replaceAll('common/rpi_i2c/rpi_i2c.c','common/rpi_spi/rpi_spi.c')),/outside/);
  const climate=name=>readFileSync(new URL('../climate/'+name,import.meta.url),'utf8');
  for(const [edit,source] of [['crc.patch','pr4.c'],['complete.patch','bounded.c'],['all-seven.patch','bounded.c']]){
    assert.equal(apply(climate(edit))[file('program7.c')],climate(source));
  }
  // An index line is metadata. The bytes of a new revision determine its identity.
  const other=apply(report.replace('+    return status;','+    return (status);'));
  assert.equal(other[path],apply(report)[path].replace('    return status;\n}\n\n\nint smbus_read_byte','    return (status);\n}\n\n\nint smbus_read_byte'));
  assert.notEqual(blob(other[path]),blob(apply(report)[path]));
});

test('Single git format-patch emails and ordinary git diffs work with LF or uniform CRLF',()=>{
  const prefix='From 8461cdf036aaba8b6d9c20709539ba4af7542e61 Mon Sep 17 00:00:00 2001\n'+
    'From: Example <review@example.invalid>\nDate: Mon, 14 Dec 2026 05:23:54 +0000\nSubject: [PATCH] Show close failure\n\n'+
    'Return the cleanup status.\n---\n common/rpi_i2c/rpi_i2c.c | 2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)\n\n';
  const mail=prefix+report+'-- \n2.52.0\n\n';
  for(const p of [report,prefix+report,mail])assert.deepEqual(apply(p.replaceAll('\n','\r\n')),apply(report));
  assert.throws(()=>apply(mail+mail));
  assert.throws(()=>apply(mail.replace('[PATCH]','[PATCH 1/2]')));
  assert.throws(()=>apply(mail.replace('Return the cleanup status.','--- a/ignored.c')));
});

test('Contextful unprefixed unified hunks preserve UTF-8 and explicit end-of-file changes',()=>{
  const head='--- a.c\t2026-12-13 13:00:00 +0000\n+++ a.c\t2026-12-14 13:00:00 +0000\n';
  const patch=(original,body)=>applySampleDiff({'a.c':original},head+body)['a.c'];
  const marker='\\ No newline at end of file\n';
  assert.equal(patch('a\nb\nc\n','@@ -1 +1,2 @@\n a\n+°C\n@@ -2,2 +3 @@\n b\n-c\n'),'a\n°C\nb\n');
  assert.equal(patch('a\nb','@@ -1,2 +1,2 @@\n a\n-b\n'+marker+'+c\n'),'a\nc\n');
  assert.equal(patch('a\nb\n','@@ -1,2 +1,2 @@\n a\n-b\n+c\n'+marker),'a\nc');
  assert.throws(()=>patch('a\nb','@@ -1,2 +1,2 @@\n a\n-b\n+c\n'));
  assert.throws(()=>patch('a\nb\nc\n','@@ -1,2 +1,2 @@\n a\n-b\n+c\n'+marker));
});

test('Reject stale, incomplete, overlapping or unsupported edits without leaking supplied text',()=>{
  const hunk=report.slice(report.indexOf('@@'));
  const invalid=[
    null,{},'',report.slice(0,-1),report.slice(0,-2),report+'\n',report+report,report+hunk,
    report+'unknown\n',report+'GIT binary patch\n',report+'--- a/untracked.c\n+++ b/untracked.c\n'+hunk,
    report.replace('@@ -288','@@ -287'),report.replace('@@ -288,7 +288','@@ -289,7 +289'),
    report.replace('return I2C_SUCCESS','return PRIVATE_TEXT'),report.replace('status =','status  ='),
    report.replace('-288,7','-288,6'),report.replace('+288,7','+288,8'),
    report.replace('return status;','return I2C_SUCCESS;'),report.replace(hunk,'@@ -291 +291 @@\n-    return I2C_SUCCESS;\n+    return status;\n'),
    report.replace(hunk,'@@ -291 +291 @@\n     return I2C_SUCCESS;\n'),
    report.replace('100644','100755'),report.replace('index ','rename from a/file\nindex '),
    report.replace('+++ b/','+++ b/../'),report.replace('--- a/','--- b/'),report.replace('b/common','b/PRIVATE_TEXT'),
    report.replaceAll(path,'../'+path),report.replaceAll(path,'/dev/null'),report.replaceAll(path,'constructor'),
    report.replace('\n','\r\n'),report+'\0\n',report+'\uD800\n',report+'\uFFFD\n','é'.repeat(131072)+'\n'
  ];
  for(const [i,p] of invalid.entries()){
    assert.throws(()=>apply(p),e=>e instanceof Error&&!e.message.includes('PRIVATE_TEXT'),'rejection '+i);
  }
  assert.deepEqual(base,paths(sources));
});
