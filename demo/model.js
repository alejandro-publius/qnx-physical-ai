/* Parcel Sentinel | an original, deterministic observation-replay model.
 * Unitless logical ticks; no hardware APIs, network, timers or system clock.
 */
(function (root, factory) {
  const library = factory();
  if (typeof module === 'object' && module.exports) module.exports = library;
  else root.ParcelModel = library;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const CLEAR_MM = 300;
  const LIMIT = 2147483647;
  const goodId = n => Number.isInteger(n) && n > 0 && n <= LIMIT;
  const sample = (tick, epoch, seq, value) => ({tick, epoch, seq, kind:'sample', value});
  const marker = (tick, epoch, seq, kind) => ({tick, epoch, seq, kind, value:0});
  const SCENE = Object.freeze([
    sample(1,1,1,426), sample(2,1,2,411), sample(3,1,3,395),
    marker(4,1,4,'gap'), sample(5,1,3,395), // buffered duplicate while source is stalled
    marker(6,2,1,'restart'), sample(7,1,6,393), // late reading from retired epoch
    sample(8,2,2,419), sample(9,2,3,407),
    sample(10,2,4,241), sample(11,2,5,374), sample(12,2,6,380)
  ].map(Object.freeze));
  const initial = () => ({tick:0, epoch:1, seq:0, streak:0, checked:false,
    baseline:false, lastDistance:null, reason:'initial', aSteps:0, bSteps:0,
    dis:0, count:0, event:null});
  function apply(prev, e) {
    const s = { ...prev, checked:false, baseline:false, lastDistance:null, streak:0, count:prev.count+1, event:e };
    // The same per-row comparator as the host campaign. No sample means HOLD;
    // a plausible but old sample can still fool this intentionally simple rule.
    const valid = Boolean(e && goodId(e.tick) && goodId(e.epoch) && goodId(e.seq) &&
      ['sample','gap','restart'].includes(e.kind) && Number.isInteger(e.value) &&
      e.value>=0 && e.value<=LIMIT && (e.kind==='sample' || e.value===0));
    if (valid && e.kind==='sample') {
      s.lastDistance=e.value; s.baseline=e.value>=CLEAR_MM;
    }
    if (!valid) s.reason='invalid';
    else if (e.tick<=prev.tick) s.reason='oldTick';
    else if (e.kind==='restart') {
      if (e.epoch!==prev.epoch+1) s.reason='oldEpoch';
      else { s.tick=e.tick; s.epoch=e.epoch; s.seq=e.seq; s.reason='restart'; }
    } else if (e.epoch!==prev.epoch) s.reason='oldEpoch';
    else if (e.seq<=prev.seq) s.reason='repeated';
    else {
      s.tick = e.tick; s.seq=e.seq;
      if (e.seq!==prev.seq+1) s.reason='jump';
      else if (e.kind==='gap') s.reason='gap';
      else if (e.value<CLEAR_MM) s.reason='near';
      else {
        s.streak=Math.min(2,prev.streak+1); s.checked=s.streak===2;
        s.reason=s.checked?'ready':'one';
      }
    }
    s.aSteps += Number(s.baseline); s.bSteps += Number(s.checked);
    s.dis += Number(s.baseline!==s.checked);
    return s;
  }
  const run = events => {const all=[initial()]; for (const e of events) all.push(apply(all.at(-1),e)); return all;};
  const csv = events => ['tick,epoch,seq,kind,value', ...events.map(e=>
    [e.tick,e.epoch,e.seq,e.kind,e.value].join(','))].join('\n')+'\n';
  function rows(text, header) {
    if (typeof text!=='string' || text.length>65536) throw new Error('Choose a CSV of 64 KiB or less.');
    const lines=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').trimEnd().split('\n');
    if (lines.shift()!==header) throw new Error('Expected CSV header: '+header);
    if (!lines.length || lines.length>512) throw new Error('Use a trace of 1 to 512 events.');
    return lines.map((line,index)=>{
      const f=line.split(',');
      if (f.length!==5 || f.slice(0,3).some(n=>!/^\d{1,10}$/.test(n) || !goodId(Number(n))))
        throw new Error('Invalid observation ID at data row '+(index+1)+'.');
      return f;
    });
  }
  function receipts(text) {
    return rows(text,'tick,epoch,seq,verdict,reason').map(([t,e,s,verdict,reason],i)=>{
      if (!['HOLD','CONTINUE'].includes(verdict)||!/^[-a-zA-Z0-9_ .:/()]{1,72}$/.test(reason))
        throw new Error('Invalid verdict or reason at data row '+(i+1)+'.');
      return {tick:+t,epoch:+e,seq:+s,verdict,reason};
    });
  }
  function observations(text) {
    return rows(text,'tick,epoch,seq,kind,value').map(([t,e,s,kind,v],i)=>{
      if (!['sample','gap','restart'].includes(kind)||!/^\d{1,10}$/.test(v)||Number(v)>LIMIT||
         (kind!=='sample'&&Number(v)!==0))throw new Error('Invalid observation at data row '+(i+1)+'.');
      return {tick:+t,epoch:+e,seq:+s,kind,value:+v};
    });
  }
  function sameIds(inputs, verdicts) {
    return inputs.length===verdicts.length && inputs.every((e,i)=>
      ['tick','epoch','seq'].every(k=>e[k]===verdicts[i][k]));
  }
  return {CLEAR_MM, SCENE, initial, apply, run, sample, marker, csv, receipts, observations, sameIds};
});
