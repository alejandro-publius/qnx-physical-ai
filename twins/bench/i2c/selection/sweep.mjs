// Independent host comparison on the same 11 pinned source files.
import {withTree} from './plan.mjs';
import {measure} from '../keep.mjs';
import {writeFileSync} from 'node:fs';
const out=process.argv[2];
if(!out || process.argv.length!==3)throw Error('Supply a new destination .json file.');
const runs=[];
for(let n=0;n<32;n++){
  const result=withTree(n,(tree,src,digest)=>{
    const run=measure(tree);
    if(run.source!==digest)throw Error('Source mismatch');
    return run;
  });
  runs.push(result);
  console.log('Checked',n,result.source.slice(0,10),result.observations.length);
}
writeFileSync(out,JSON.stringify({host:process.platform+' '+process.arch,runs})+'\n',{flag:'wx'});
