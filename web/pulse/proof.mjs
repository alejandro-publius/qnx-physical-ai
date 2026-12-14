import {slot,generation,replay} from './model.mjs';

const names=['open','same slot','same generation'];
const inputs=mask=>names.filter((_,bit)=>mask & (1<<bit));

// Every check has 1 <= pulse <= current <= n. Each such pair is reachable:
// finish earlier requests, hold this pulse, advance the publisher, then check.
// Build a full, valid replay so a user can inspect the counterexample directly.
export function witness(n,pulse,current,open){
  if(![n,pulse,current].every(Number.isInteger)||pulse<1||pulse>current||current>n||n>16)
    throw Error('Invalid check state.');
  const prefix='PRRP'.repeat(pulse-1)+'PR'+'PP'.repeat(current-pulse)+(open?'':'P')+'R';
  const tail=(open?'P':'')+'RR'.repeat(current-pulse)+'PRRP'.repeat(n-current);
  return {trace:prefix+tail,step:prefix.length};
}

export function minimum(n,slots){
  if(!Number.isInteger(n)||n<2||n>16||!Number.isInteger(slots)||slots<1||slots>n)
    throw Error('Invalid scope for a receiver proof.');
  const states=[];
  for(let current=1;current<=n;current++)for(let pulse=1;pulse<=current;pulse++)for(const open of [true,false]){
    const mask=Number(open) | (slot(current,slots)===slot(pulse,slots)?2:0) |
      (generation(current,slots)===generation(pulse,slots)?4:0);
    states.push({current,pulse,open,mask,expected:open&&pulse===current});
  }
  // A subset is sufficient exactly when no two observations require opposite replies.
  const viable=[];
  for(let subset=0;subset<8;subset++){
    const answers=new Map();
    let consistent=true;
    for(const {mask,expected} of states){
      const observed=mask&subset;
      if(answers.has(observed)&&answers.get(observed)!==expected){consistent=false;break}
      answers.set(observed,expected);
    }
    if(consistent)viable.push(subset);
  }
  viable.sort((a,b)=>inputs(a).length-inputs(b).length);
  const mask=viable[0];
  // All positive decisions have every signal set, so conjunction is sufficient.
  if(!mask||!states.every(x=>((x.mask&mask)===mask)===x.expected))throw Error('No verified rule.');
  const pair=slots<n?[slots+1,1].map(pulse=>{
    const point=witness(n,pulse,slots+1,true);
    return {...point,order:String(replay(point.trace,slots).order)};
  }):[];
  return {states:states.length,inputs:inputs(mask),mask,viable,pair};
}

export function header(n,slots){
  const {inputs,mask,states}=minimum(n,slots);
  return `/* QNX Hub. Minimum of three Boolean tests for up to ${n} requests and ${slots} rotating IDs.
 * Verified across ${states} possible check states. Required: ${inputs.join(', ')}.
 * A pulse must carry its original generation. Keep serials unique while in flight.
 * Recalculate when the pool or request bound changes. */
#ifndef HUB_MINIMUM_H
#define HUB_MINIMUM_H
#define HUB_BOUND ${n}
#define HUB_POOL ${slots}
static inline int hub_should_alert(int open, int same_slot, int same_generation) {
    const unsigned observed = (!!open) | ((!!same_slot) << 1) | ((!!same_generation) << 2);
    return (observed & ${mask}u) == ${mask}u;
}
#endif
`;
}
