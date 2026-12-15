import {inspectRow,requireCheck} from './judge.mjs';

// The model is the verified checkoutModel() bundled with the reviewer. Only
// two maps of source text come from the review. No uploaded C is executed.
export async function assessImpact(model,before,after,hash){
  const {paths,target,kernel,compiler,basis}=model;
  const validHash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
  const encode=new TextEncoder();
  function snapshot(tree){
    requireCheck(tree&&typeof tree==='object'&&!Array.isArray(tree)&&Object.keys(tree).length===paths.length,
      'Expected the complete set of sample sources.');
    return paths.map(path=>{
      const source=Object.getOwnPropertyDescriptor(tree,path)?.value;
      requireCheck(typeof source==='string'&&source.length>0&&source.length<=262144&&
        !/[\0\uD800-\uDFFF]/u.test(source)&&encode.encode(source).length<=262144,
        'Expected UTF-8 source up to 256 KiB at '+path+'.');
      return source;
    });
  }
  // Snapshot both sides before awaiting any browser digests. Preserve all
  // bytes, including whitespace, line endings and comments.
  const left=snapshot(before),right=snapshot(after);
  const changed=paths.filter((_,i)=>left[i]!==right[i]);
  async function digest(text){
    const result=await hash(text);
    requireCheck(validHash(result),'Expected a SHA-256 digest.');
    return result;
  }
  const original=left.map(digest);
  const candidate=right.map((text,i)=>text===left[i]?original[i]:digest(text));
  const [a,b]=await Promise.all([Promise.all(original),Promise.all(candidate)]);

  function lookup(app,files){
    const inputs=app.deps.map(i=>files[i]);
    const matches=model.reference.filter(r=>r.id===app.id&&r.inputs.length===inputs.length&&
      inputs.every((value,i)=>value===r.inputs[i]));
    if(!matches.length)return {known:false,pass:null,report:null,read:null,bin:null,binary:null,rows:[],inputs};
    const ref=matches[0];
    requireCheck(matches.length===1&&Number.isInteger(ref.bin)&&ref.bin>=0&&validHash(ref.binary)&&
      Array.isArray(ref.rows)&&ref.rows.length===2,'Expected one recorded QNX build and both observations for '+app.name+'.');
    const rows=[0,1].map(f=>inspectRow(ref.rows[f],app,f));
    const [clean,fault]=rows;
    const report=clean.cleanup===0&&clean.exit===0&&fault.cleanup===-4&&fault.exit===1;
    const read=rows.every(r=>r.next===73&&r.cached===0&&r.lock===0);
    return {known:true,pass:rows.every(r=>r.pass),report,read,bin:ref.bin,binary:ref.binary,rows,inputs};
  }
  const contracts={report:{gained:0,lost:0},read:{gained:0,lost:0}};
  const apps=model.apps.map(app=>{
    const prior=lookup(app,a),next=lookup(app,b);
    const touched=app.deps.filter(i=>left[i]!==right[i]).map(i=>paths[i]);
    const gained=[],lost=[];
    // An unmeasured build is neither a failure nor an improvement.
    if(prior.known&&next.known)for(const key of Object.keys(contracts)){
      if(!prior[key]&&next[key]){gained.push(key);contracts[key].gained++}
      if(prior[key]&&!next[key]){lost.push(key);contracts[key].lost++}
    }
    return {id:app.id,name:app.name,changed:touched,before:prior,after:next,gained,lost,
      newFailure:prior.pass===true&&next.pass===false,newlyUnverified:prior.known&&!next.known};
  });

  const count=predicate=>apps.filter(predicate).length;
  async function summary(side,files){
    // Match the ordinary host and target checkout receipt's source identity.
    const source=await digest(JSON.stringify(paths.map((path,i)=>[path,files[i]])));
    const total=key=>count(app=>app[side][key]===true);
    const known=total('known');
    return {source,known,unknown:apps.length-known,passed:total('pass'),report:total('report'),read:total('read')};
  }
  const [prior,next]=await Promise.all([summary('before',a),summary('after',b)]);
  return {target,kernel,compiler,basis,changed,affected:count(app=>app.changed.length),
    before:prior,after:next,gained:count(app=>app.gained.length),lost:count(app=>app.lost.length),
    unknown:next.unknown,newFailures:count(app=>app.newFailure),contracts,apps};
}
