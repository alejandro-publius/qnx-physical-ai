// Digits encode attempts, acknowledgment, arrivals, queued, ignored, resets,
// and the count after a separate order. Schedule is the major dimension.
export function reviewGate(obj,contract,paths){
  if(!obj||typeof obj!=='object'||Object.keys(obj).sort().join()!=='candidate,contract,observed,platform,schema'||
      obj.schema!=='hub-queue-gate/1'||obj.contract!==contract.id||
      !['linux','darwin'].includes(obj.platform)||typeof obj.candidate!=='string'||!/^[a-f0-9]{64}$/.test(obj.candidate)||
      typeof obj.observed!=='string'||!/^[0-9]{25200}$/.test(obj.observed))throw Error('Wrong gate version or incomplete matrix');
  let failing=0,dupes=0,first=null;
  for(let i=0;i<3600;i++){
    const path=paths[Math.floor(i/240)],key=i%240+1;
    const [tries,ack,inbox,queued,dropped,resets,end]=[...obj.observed.slice(i*7,i*7+7)].map(Number);
    const actual=path.slice(0,tries);
    if(tries<1||tries>3||ack!==Number(actual.endsWith('C'))||actual.slice(0,-1).includes('C')
      ||inbox!==actual.replaceAll('B','').length||queued+dropped!==inbox||resets!==0||end<queued||end>queued+1)
      throw Error('Inconsistent observations for '+path+' at ID '+key);
    const target=path.includes('C')?path.indexOf('C')+1:3;
    const reason=tries!==target?'Stopped before the retry budget was used':
      queued>1?'Duplicate job':queued!==Math.min(1,inbox)?'Dropped the first arrival':
      end!==queued+1?'Lost the distinct control order':'';
    if(queued>1)dupes++;
    if(reason){
      failing++;
      if(!first)first={reason,key,path,tries,ack,queued,end};
    }
  }
  return {failing,dupes,first,known:obj.candidate===contract.original};
}
