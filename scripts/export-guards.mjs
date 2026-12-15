// Headless equivalent of the offline export. Obtain the expected bytes
// directly from the original serial block and never execute returned code.
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {recording} from '../climate/guest.mjs';
import {data,modules} from '../climate/check.mjs';
import {suite,ensure} from '../climate/model.mjs';
import {inspectScan} from '../climate/scan.mjs';
import {coverageMasks,smallestSuite,extendCoverage} from '../climate/cover.mjs';
import {guardFiles} from '../climate/guard-files.mjs';
import {guardBundle} from '../lib/guards.mjs';
import {appendFiles} from '../web/append.mjs';

async function main(){
  const [output,option,...rest]=process.argv.slice(2);
  ensure(output?.endsWith('.zip')&&!rest.length,'Use node scripts/export-guards.mjs NEW.zip [--initial | scan.json.gz]');
  const fixture=suite(data());
  let raw;
  const native=recording((name,rows,observed)=>{if(name==='bounded')raw=observed});
  const {record,kit}=guardBundle(native);
  let variants=record.matrix,selected,masks;
  if(option&&option!=='--initial'){
    ensure(statSync(option).size<=2400000,'Compressed scan too large.');
    const packet=JSON.parse(gunzipSync(readFileSync(option),{maxOutputLength:2400000}));
    const hash=b=>createHash('sha256').update(b).digest('hex');
    const scan=await inspectScan(modules(),packet,fixture,hash);
    const next=extendCoverage(record,scan);
    if(next.message)console.log(next.message);
    else ({variants,selected,masks}=next);
  }
  if(!selected){
    if(option==='--initial')variants=variants.slice(0,-1);
    masks=coverageMasks(variants,record.cases);
    selected=smallestSuite(masks,variants.length);
  }
  const files=guardFiles(record,fixture.rows,raw,selected,variants,masks);
  const blob=appendFiles(kit,Object.entries(files));
  writeFileSync(output,new Uint8Array(await blob.arrayBuffer()),{mode:0o600,flag:'wx'});
  console.log(selected.length+' cases cover '+variants.length+' measured changes · '+selected.map(i=>fixture.rows[i].id).join(' / '));
}
main().catch(error=>{console.error(error.message);process.exitCode=2});
