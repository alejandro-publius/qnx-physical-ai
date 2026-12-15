// Each set bit represents one revision whose entire observation differs
// from the repaired client's result. Search by number of tests, not by score.
export function smallestSuite(masks,count){
  if(!Number.isInteger(count)||count<1||count>16)throw Error('Choose 1 to 16 revisions.');
  const goal=(1<<count)-1,examples=new Map();
  let union=0;
  for(const [i,mask] of masks.entries()){
    if(!Number.isInteger(mask)||mask<0||mask>goal)throw Error('Invalid coverage mask.');
    if(mask&&!examples.has(mask))examples.set(mask,i);
    union|=mask;
  }
  if(union!==goal)throw Error('At least one revision matches the entire suite.');
  // Equal masks are interchangeable. A strict subset can always be replaced
  // by a superset without increasing the number of tests in a solution.
  const distinct=[...examples.keys()];
  const options=distinct.filter(a=>!distinct.some(b=>a!==b&&(a&b)===a));
  const rows=new Int32Array(goal+1),queue=[0],parent=new Int32Array(goal+1).fill(-1);
  parent[0]=0;
  for(let k=0;k<queue.length;k++){
    const mask=queue[k];
    for(const add of options){
      const next=mask|add;
      if(parent[next]!==-1)continue;
      parent[next]=mask;
      // A mask may have several predecessors. Keep the specific row used
      // on first discovery so tied solutions are reproducible.
      rows[next]=examples.get(add);
      if(next===goal){
        const selected=[];
        for(let v=goal;v;v=parent[v])selected.push(rows[v]);
        return selected.reverse();
      }
      queue.push(next);
    }
  }
  throw Error('Incomplete coverage search.');
}

export function coverageMasks(matrix,total){
  const width=Math.ceil(total/8),masks=new Uint16Array(total);
  if(!matrix.length||matrix.length>16)throw Error('Invalid revision count.');
  matrix.forEach(({hits},bit)=>{
    const bytes=atob(hits);
    if(bytes.length!==width)throw Error('Incomplete coverage record.');
    for(let i=0;i<total;i++)if(bytes.charCodeAt(i>>3)&(1<<(i&7)))masks[i]|=1<<bit;
  });
  return masks;
}

// Include only differing rows of one previously validated scan. The
// imported observation is never used as the expected output of a C test.
export function extendCoverage(record,scan){
  const label='Returned scan '+scan.source.slice(0,10);
  if(!scan.failures.length)return {message:label+' matches all '+record.cases.toLocaleString('en-US')+' cases. No failing test to retain.'};
  const known=record.matrix.find(v=>v.source===scan.source);
  if(known&&known.output!==scan.digest)throw Error('Reported outputs conflict with the recorded source.');
  const duplicate=known||record.matrix.find(v=>v.output===scan.digest);
  if(duplicate)return {message:'Already measured · '+duplicate.label+'. No duplicate revision added.'};
  const masks=coverageMasks(record.matrix,record.cases);
  for(const i of scan.failures)masks[i]|=1<<record.matrix.length;
  const variants=[...record.matrix,{source:scan.source,output:scan.digest,label,count:scan.failures.length}];
  return {selected:smallestSuite(masks,variants.length),variants,masks,label};
}
