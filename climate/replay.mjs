import {names,ensure,validate,hex,describe,reading,checks} from './model.mjs';
export function packet(model,run,input){
  validate(input);
  return {schema:'hub.sht31.case/1',base:model.base,adapter:model.adapter,input:hex(input),
    clients:names.map(name=>({name,source:model.clients[name].source,observed:hex(run(name,input))}))};
}
export function verifyPacket(model,run,value){
  ensure(value?.schema==='hub.sht31.case/1'&&typeof value.input==='string'&&/^[a-f0-9]{88}$/.test(value.input),'Choose a Hub SHT31 case.');
  const input=Uint8Array.from(value.input.match(/../g),x=>parseInt(x,16));
  ensure(JSON.stringify(value)===JSON.stringify(packet(model,run,input)),'The case, program identity or recorded outcome differs from this build.');
  return input;
}
export function sampleWindow(input,start,length){
  validate(input);
  ensure(Number.isInteger(start)&&Number.isInteger(length)&&start>=0&&length>0&&start+length<=input[0],'Invalid replay window.');
  const row=new Uint8Array(input.length);row[0]=length;row[1]=input[1];
  row.set(input.subarray(2+7*start,2+7*(start+length)),2);return row;
}
// Retain the failure mechanism. A startup or shutdown error cannot substitute
// for a persistent measurement failure. Each window begins at a fresh startup.
export function minimize(run,input){
  validate(input);
  const character=row=>{
    const result=describe(run('bounded',row));
    const prior=describe(run('pr4',row));
    if(!row[1]&&result.exit===1&&!result.ended&&result.cleanups===1&&prior.exit===0)return 'persistent';
    const stock=describe(run('original',row));
    const different=stock.mask&~prior.mask;
    for(let i=0;i<row[0];i++)if(different&(1<<i)&&!checks(reading(row,i)).every(Boolean))return 'checksum';
    return '';
  };
  const reason=character(input);
  if(!reason)return null;
  let tested=0;
  for(let n=1;n<=input[0];n++)for(let start=0;start<=input[0]-n;start++){
    const row=sampleWindow(input,start,n);tested++;
    if(character(row)===reason)return {input:row,start,tested,reason};
  }
  throw Error('No matching replay.');
}
