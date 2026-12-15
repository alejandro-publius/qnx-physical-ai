// Rebuild the fault matrix against the pinned QNX serial recording.
// Only built-in, reviewed edits are compiled. Imported scans are data only.
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {host,here,data} from '../climate/check.mjs';
import {OUT,suite,ensure} from '../climate/model.mjs';
import {recording} from '../climate/guest.mjs';
import {challenge,change,edits} from '../climate/edits.mjs';
import {coverageMasks,smallestSuite} from '../climate/cover.mjs';

const sha=body=>createHash('sha256').update(body).digest('hex');
const base=readFileSync(join(here,'bounded.c'),'utf8');
export function measureGuards(){
  const {rows,bytes}=suite(data());
  let baseline;
  const {serial,report}=recording((name,_,raw)=>{if(name==='bounded')baseline=Buffer.from(raw)});
  ensure(sha(bytes)===report.inputs&&host('bounded',bytes).equals(baseline),'Host control differs from QNX.');
  const dir=mkdtempSync(join(tmpdir(),'hub-guard-')),file=join(dir,'edit.c');
  try{
    const matrix=[...edits,challenge].map(edit=>{
      const body=change(base,edit);
      writeFileSync(file,body);
      const actual=host(null,bytes,undefined,file);
      ensure(actual.length===baseline.length,'Incomplete sensor measurements.');
      const hits=Buffer.alloc(Math.ceil(rows.length/8));
      let count=0;
      for(let i=0;i<rows.length;i++){
        const start=i*OUT,end=start+OUT;
        if(actual.subarray(start,end).equals(baseline.subarray(start,end)))continue;
        hits[i>>3]|=1<<(i&7);count++;
      }
      ensure(count,'Undetected edit '+edit[0]);
      return {label:edit[0],source:sha(body),output:sha(actual),count,hits:hits.toString('base64')};
    });
    return {schema:'hub.guard/1',serial,source:sha(base),inputs:sha(bytes),expected:sha(baseline),cases:rows.length,matrix};
  }finally{rmSync(dir,{recursive:true,force:true})}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const record=measureGuards(),{rows}=suite(data());
  const file=join(here,'verified/guards.json'),text=JSON.stringify(record,null,2)+'\n';
  if(process.argv[2]==='--record')writeFileSync(file,text);
  else ensure(readFileSync(file,'utf8')===text,'Host measurements changed.');
  const masks=coverageMasks(record.matrix,record.cases);
  const training=masks.map(mask=>mask&((1<<edits.length)-1));
  for(const [table,count] of [[training,edits.length],[masks,edits.length+1]]){
    const selected=smallestSuite(table,count);
    console.log(count+' edits · '+selected.length+' tests');
    for(const i of selected)console.log(i,rows[i].id,masks[i].toString(2).padStart(edits.length+1,'0'));
  }
  console.log(record.matrix.map(({label,count})=>label+' · '+count).join('\n'));
}
