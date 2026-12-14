// Shared by the browser and the CLI. Recompute the verdict from each observation.
// Source and host identity are supplied by the runner, never authenticated here.
export function reviewReturn(payload, contract) {
  const check=(ok,s)=>{if(!ok)throw Error(s)};
  const exact=(o,names)=>o && typeof o==='object' && Object.keys(o).sort().join(' ')===[...names].sort().join(' ');
  check(exact(payload,['format','target','contract','runs','kind']) && payload.format==='hub-i2c/1' &&
    payload.contract===contract,'Use the test kit from this release.');
  check(/^(darwin|linux) [a-z0-9_]{1,16}$/.test(payload.target) && typeof payload.target==='string','Expected a host result.');
  const demo=payload.kind==='rehearsal';
  check((demo||payload.kind==='checkout') && Array.isArray(payload.runs) && payload.runs.length===(demo?3:1),'Incomplete revision list.');
  const sources=["2dc66b777b883d4e8b72d8ea5104d1f710ab8ea631ceb08d232168811f73b855", "5fddf3e86c488db060a07a01aa24e926380e5c48f85d0b6e85936e335cd05712", "3fcc0099b3fa20ead442b29feadc887cbe278cb6d3c63216e474b5c1da97401a"];
  const transfersBySample=[1, 9, 2, 7794, 2, 4, 9];
  return payload.runs.map((entry,n)=>{
    check(exact(entry,['source','observations']) && typeof entry.source==='string' &&
      /^[a-f0-9]{64}$/.test(entry.source) && Array.isArray(entry.observations) && entry.observations.length===28,'Expected a source digest and 28 observations.');
    if(demo)check(entry.source===sources[n],'This rehearsal uses a different revision.');
    let pos=0, reported=0, clean=0;
    const misses=[],dirty=[];
    for(const id of [1,5,6,2,4,7,8]) {
      let calls;
      for(const mode of ['mock','os']) for(const fault of [0,1]) {
        const row=entry.observations[pos++];
        check(Array.isArray(row)&&row.length===8,'Incomplete process row.');
        const [client,m,f,transfers,closes,ebadf,cleanup,exit]=row;
        check(client===id && m===mode && f===fault && ebadf===fault && closes===1 &&
          Number.isSafeInteger(transfers) && transfers>0 && transfers<=9999999 &&
          (calls===undefined||transfers===calls) && [0,-4].includes(cleanup) &&
          Number.isInteger(exit) && exit>=0 && exit<126,'Invalid or reordered observation '+pos+'.');
        if(demo) {
          const expectedExit=(fault && (n===1 || id!==8))?1:0;
          check(transfers===transfersBySample[Math.floor((pos-1)/4)] &&
            cleanup===(fault?-4:0) && exit===expectedExit,'Rehearsal differs at observation '+pos+'.');
        }
        calls=transfers;
        if(fault) {
          if(cleanup===-4 && exit!==0)reported++;
          else misses.push({id,mode,cleanup,exit});
        } else if(cleanup===0 && exit===0)clean++;
        else dirty.push({id,mode,cleanup,exit});
      }
    }
    return {name:demo?['Direct calls','Checked wrapper','Later edit'][n]:'Your checkout',
      source:entry.source, reported, clean, misses, dirty, pass:reported===14 && clean===14};
  });
}
