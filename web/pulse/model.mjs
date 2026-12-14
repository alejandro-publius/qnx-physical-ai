// Interleave one producer (open, close) with a FIFO reader (receive, check).
// A request's pulse exists as soon as its open completes. No timing probabilities.
export const policies = ['Open flag', 'Slot ID', 'Open + slot', 'Open + slot + generation'];
export const slot = (id, slots) => id ? (id-1)%slots+1 : 0;
export const generation = (id, slots) => id ? Math.floor((id-1)/slots)+1 : 0;
function validate(n, slots) {
  if (!Number.isInteger(n) || n<2 || n>16 || !Number.isInteger(slots) || slots<1 || slots>n)
    throw Error('Choose 2–16 requests and at most one slot per request.');
}
function policy(k) {
  if (!Number.isInteger(k)||k<0||k>=policies.length) throw Error('Unknown check.');
}
function decisions(i,j,slots) {
  const open=i%2===1, current=Math.ceil(i/2), held=Math.ceil(j/2);
  const same=slot(current,slots)===slot(held,slots);
  return [open,same,open&&same,open&&same&&generation(current,slots)===generation(held,slots)];
}

// Each path is uniquely described by its producer and reader step counts.
// Count valid suffixes once per state, sharing the work even across very large orders.
export function solve(n,slots) {
  validate(n,slots);
  const end=2*n, cache=new Map();
  const next=(i,j)=> {
    const edges=[];
    if(i<end) edges.push(['P',i+1,j,[false,false,false,false]]);
    if(j<end && (j%2 || j<i)) {
      // The reference asks if exactly this request opened but did not yet close.
      const bad=j%2 ? decisions(i,j,slots).map(v=>v!==(i===j)) : [false,false,false,false];
      edges.push(['R',i,j+1,bad]);
    }
    return edges;
  };
  function count(i,j) {
    const key=i*(end+1)+j;
    if(cache.has(key))return cache.get(key);
    const leaf=i===end && j===end;
    const out={total:leaf?1n:0n,pass:Array(4).fill(leaf?1n:0n)};
    for(const [,a,b,bad] of next(i,j)){
      const child=count(a,b);
      out.total+=child.total;
      child.pass.forEach((p,k)=>{if(!bad[k])out.pass[k]+=p});
    }
    cache.set(key,out);
    return out;
  }
  const {total,pass}=count(0,0);
  const fails=pass.map(p=>total-p);
  // Select any order without enumerating earlier orders. Optional filter retains failures only.
  function select(rank,k=null){
    if(k!==null) policy(k);
    if(typeof rank!=='bigint'||rank<1n||rank>(k===null?total:fails[k])) throw Error('Order outside this set.');
    let i=0,j=0,trace='',failed=false;
    while(i+j<end*2){
      for(const [step,a,b,bad] of next(i,j)){
        const child=count(a,b);
        const size=k===null||failed||bad[k]?child.total:child.total-child.pass[k];
        if(rank>size){rank-=size;continue}
        failed=failed||!!bad[k]; i=a;j=b; trace+=step; break;
      }
    }
    return trace;
  }
  function rank(trace){
    if(typeof trace!=='string'||trace.length!==end*2)throw Error('Incomplete order.');
    let i=0,j=0,order=1n;
    for(const t of trace){
      const edges=next(i,j), edge=edges.find(e=>e[0]===t);
      if(!edge)throw Error('Order violates FIFO or request order.');
      if(edge!==edges[0])order+=count(i+1,j).total;
      i=edge[1];j=edge[2];
    }
    return order;
  }
  return {n,slots,total,pass,fails,select,rank,states:cache.size};
}

export function replay(trace,slots) {
  const n=trace.length/4;
  const model=solve(n,slots);
  const order=model.rank(trace);
  let i=0,j=0,held=0;
  const queue=[],frames=[];
  for(const step of trace){
    let action,id,votes=null,expected=null;
    if(step==='P'){
      id=Math.floor(i/2)+1;
      action=i++%2?'Close':'Open';
      if(action==='Open')queue.push(id);
    } else if(j%2===0) {
      id=held=queue.shift();action='Receive';j++;
    } else {
      id=held;action='Check';
      expected=i===j;
      votes=decisions(i,j,slots);j++;
    }
    const live=Math.ceil(i/2);
    frames.push({action,id,live,held,open:i%2===1,queue:[...queue],votes,expected});
    if(action==='Check')held=0;
  }
  return {model,trace,order,frames};
}

export function inspectReceipt(data) {
  if(data?.schema!=='hub-pulse/1'||!['host','qnx8-x86_64','qnx8-aarch64le'].includes(data.target)||
    typeof data.trace!=='string'||data.trace.length>64||!Array.isArray(data.checks))throw Error('Invalid pulse receipt.');
  const run=replay(data.trace,data.slots);
  const checks=run.frames.filter(f=>f.votes);
  if(data.checks.length!==checks.length)throw Error('Missing checks.');
  checks.forEach((f,i)=>{
    const row=[f.id,f.live,+f.open,...f.votes.map(Number)];
    if(JSON.stringify(data.checks[i])!==JSON.stringify(row))throw Error('Receipt differs at check '+(i+1)+'.');
  });
  return run;
}
