import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {here} from '../climate/check.mjs';
import {edits,challenge,change} from '../climate/edits.mjs';
import {ensure} from '../climate/model.mjs';
import {coverageMasks} from '../climate/cover.mjs';
import {zip} from './archive.mjs';

const makefile=[
  'SAMPLE ?= bounded.c',
  '.PHONY: check clean',
  'check:',
  '\t$(CC) -std=c11 -O2 -ffp-contract=off -I. -DSAMPLE_FILE=\'"$(SAMPLE)"\' check.c -o hub-test',
  '\t./hub-test',
  'clean:',
  '\trm -f hub-test',''
].join('\n');

export function guardBundle(native){
  const read=f=>readFileSync(join(here,f),'utf8');
  const record=JSON.parse(read('verified/guards.json')),base=read('bounded.c');
  const ref=native.report.clients.find(c=>c.name==='bounded');
  const expected=[...edits,challenge];
  ensure(record.schema==='hub.guard/1'&&record.serial===native.serial&&record.source===ref.source&&
    record.expected===ref.digest&&record.inputs===native.report.inputs&&record.cases===ref.stats.cases&&
    record.matrix.length===expected.length,'Stale sensor coverage.');
  const masks=coverageMasks(record.matrix,record.cases);
  record.matrix.forEach(({label,source,count},bit)=>{
    const hash=createHash('sha256').update(change(base,expected[bit])).digest('hex');
    ensure(label===expected[bit][0]&&source===hash&&count>0&&
      masks.reduce((n,m)=>n+!!(m&(1<<bit)),0)===count,'Incorrect edit record.');
  });
  const adapter=read('adapter.c'),start=adapter.indexOf('#ifndef __wasm__\nint main(void) {');
  ensure(start>0,'Unknown adapter driver.');
  const kit=zip({
    'check.c':adapter.slice(0,start).replace('"original.c"','"bounded.c"')+read('guard-main.c'),
    'original.c':read('original.c'),'pr4.c':read('pr4.c'),
    'rpi_i2c.h':read('shim/rpi_i2c.h'),'bounded.c':base,'challenge.c':change(base,challenge),
    'LICENSE-Hub.txt':readFileSync(new URL('../LICENSE',import.meta.url)),
    'Makefile':makefile,'README.md':read('guard-readme.md'),'LICENSE':read('LICENSE'),'NOTICE.md':read('NOTICE.md')
  });
  return {kit,record};
}
