import {createHash} from 'node:crypto';
import {inputs,pins,sha} from '../twins/bench/i2c/matrix.mjs';
import {file,keys,edits} from '../twins/bench/i2c/selection/plan.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';

const blobID=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');

// A continuation must apply on top of the user's exact source. For the
// recovery-only library the status check sits five lines farther down.
export function impactBundle(table){
  const {sources}=inputs(),lib=file('upstream.c');
  const original=Object.fromEntries(keys.map(k=>[file(k),sources[k]]));
  const base=pins['upstream.c'].raw.split('/')[2];
  const meta=[
    [0,base,'649edff939997baffec5324f7068b7a55e2a32e5'],
    [1,'8461cdf036aaba8b6d9c20709539ba4af7542e61','bc7e2614fe2741c94d1ef54f446a57e9bf77cd86'],
    [32,pins['pr3.c'].raw.split('/')[2],'45a5064cdfff5e9ad687b3b78d2d1e1b025b72bf']
  ];
  const signature=tree=>sha(JSON.stringify(Object.keys(original).map(p=>[p,sha(tree[p])])));
  const trees=Array.from({length:64},(_,m)=>m?applySampleDiff(original,diff(m)):original);
  for(const [mask,commit,blob] of meta){
    if(!/^[0-9a-f]{40}$/.test(commit)||blobID(trees[mask][lib])!==blob)
      throw Error('Unexpected I²C library input for '+commit);
  }
  if(trees[32][lib]!==sources['pr3.c'])throw Error('I²C projection differs from PR #3.');
  const line=edits[0].replace(/^index [^\n]*\n/m,'').replace('@@ -288,7 +288,7 @@','@@ -293,7 +293,7 @@');
  const library={0:diff(33),1:diff(32),32:line,33:''};
  for(const [mask,tree] of trees.entries()){
    if(signature(tree)!==table[mask].digest)throw Error('Source set differs at '+mask);
    if(mask===63)continue;
    const next=library[mask&33]+diff(30&~mask);
    if(signature(applySampleDiff(tree,next))!==table[63].digest)
      throw Error('Unverified remaining edits at '+mask);
  }
  return {original,base,meta,line};
}
