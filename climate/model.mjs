// Test vectors use six response bytes, not recordings of command timing.
export const names=['original','pr4','bounded'];
export const labels=['QNX sample','CRC · PR #4','Hub repair'];
export const codes=['.','T','H','W','R'];
export const faultLabels=['Recorded','Temp bit','Humidity bit','Write error','Read error'];
export const IN=44,OUT=56;
export function ensure(ok,msg){if(!ok)throw Error(msg)}
export function octets(hex){
  ensure(typeof hex==='string'&&/^[0-9a-fA-F]{12}$/.test(hex),'Expected exactly six hexadecimal bytes per reading.');
  return Uint8Array.from(hex.match(/../g),x=>parseInt(x,16));
}
export const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
// Polynomial long division, independently of the C implementation. Two MSB-first bytes.
export function crc(a,b){
  let v=((a^255)<<16)|(b<<8);
  for(let bit=23;bit>=8;bit--)if(v&(1<<bit))v^=0x131<<(bit-8);
  return v&255;
}
export const checks=b=>[crc(b[0],b[1])===b[2],crc(b[3],b[4])===b[5]];
export function validateFrames(data){
  ensure(data.capture==='6ca96c7e96fa298feca4ef77c81ace65bf14de76e4288bf5cef16b6831e5ddbf'&&data.address===69&&data.openBits===28,'Unexpected capture.');
  ensure(data.frames.length===12&&data.frames.every(f=>checks(octets(f)).every(Boolean)),'Invalid recorded checksum.');
  ensure(crc(0xbe,0xef)===0x92,'CRC check value differs.');
  return data.frames.map(octets);
}
export function encode(frames,pattern='TTTTTT',start=0,flags=0){
  ensure(typeof pattern==='string'&&/^[.THWR]{1,6}$/.test(pattern)&&Number.isInteger(start)&&start>=0&&start+pattern.length<=frames.length,'Choose one to six consecutive readings.');
  ensure([0,1,2,4].includes(flags),'Invalid control.');
  const input=new Uint8Array(IN);input[0]=pattern.length;input[1]=flags;
  for(let i=0;i<pattern.length;i++){
    const pos=2+7*i,c=pattern[i];
    input[pos]=c==='W'?1:c==='R'?2:0;
    input.set(frames[i+start],pos+1);
    if(c==='T')input[pos+1]^=1;
    if(c==='H')input[pos+4]^=1;
  }
  return input;
}
export function validate(input){
  ensure(input instanceof Uint8Array&&input.length===IN&&input[0]>0&&input[0]<=6&&[0,1,2,4].includes(input[1]),'Invalid replay input.');
  for(let j=0;j<input[0];j++)ensure(input[2+7*j]<=2,'Unknown transport error.');
  ensure(!input.subarray(2+input[0]*7).some(Boolean),'Unexpected trailing replay bytes.');
}
export function flip(input,index,bit){
  ensure(Number.isInteger(index)&&index>=0&&index<input[0]&&Number.isInteger(bit)&&bit>=0&&bit<48,'Unknown bit or reading.');
  const changed=input.slice();changed[3+7*index+(bit>>3)]^=1<<(bit%8);return changed;
}
export function reading(input,i){return input.subarray(3+i*7,9+i*7)}
export function describe(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const [exit,attempts,reads,cleanups,mask,ended,init,invalid]=bytes;
  ensure(!invalid&&attempts<=6&&reads<=attempts&&mask<(1<<attempts),'Unexpected C adapter observation.');
  const values=Array.from({length:attempts},(_,i)=>mask&(1<<i)?
    [view.getFloat32(8+i*8,true),view.getFloat32(12+i*8,true)]:null);
  return {exit,attempts,reads,cleanups,mask,ended,init,values,printed:values.filter(Boolean).length};
}
export function oracle(input,name){
  const result=new Uint8Array(OUT);
  const v=new DataView(result.buffer),flags=input[1];
  const policy=name==='bounded';
  if(flags===1||flags===2){
    result[0]=policy?1:255;result[3]=+policy;result[6]=flags;
    return result;
  }
  result[6]=2;result[3]=1;
  let streak=0;
  for(let i=0;i<input[0];i++){
    const type=input[2+i*7],b=reading(input,i);
    result[1]++;if(type!==1)result[2]++;
    if(type||name!=='original'&&!checks(b).every(Boolean)){
      streak++;
      if(policy&&streak===3){result[0]=1;return result}
      continue;
    }
    result[4]|=1<<i;streak=0;
    const t=256*b[0]+b[1],h=256*b[3]+b[4];
    v.setFloat32(8+i*8,-45+Math.fround(175*t/65535),true);
    v.setFloat32(12+i*8,100*h/65535,true);
  }
  result[5]=1;result[0]=+(policy&&flags===4);
  return result;
}
export function suite(data){
  const frames=validateFrames(data),rows=[];
  const add=(group,id,input)=>rows.push({group,id,input});
  for(let i=0;i<frames.length;i++){
    const base=encode(frames,'.',i);
    add('clean','frame '+(i+1),base);
    for(let a=0;a<48;a++){
      const changed=flip(base,0,a);
      add('one','frame '+(i+1)+' bit '+a,changed);
      for(let b=a+1;b<48;b++)add('two','frame '+(i+1)+' bits '+a+' + '+b,flip(changed,0,b));
    }
  }
  for(let n=0;n<5**6;n++){
    let pattern='',k=n;
    for(let i=0;i<6;i++){pattern=codes[k%5]+pattern;k=Math.floor(k/5)}
    add('sequence',pattern,encode(frames,pattern));
  }
  for(const flag of [1,2,4])add('control','control '+flag,encode(frames,'......',0,flag));
  // A complete, valid sensor payload can be replayed without failing its checksums.
  const stale=encode(frames,'......');
  stale.set(frames[0],3+7*5);
  add('stale','repeat frame 1 at index 6',stale);
  const bytes=new Uint8Array(rows.length*IN);
  rows.forEach(({input},i)=>bytes.set(input,i*IN));
  return {rows,bytes};
}
export function engine(clients){
  const states=new Map();
  return (name,input)=>{
    ensure(names.includes(name),'Unknown bundled client.');
    validate(input);
    if(!states.has(name)){
      const mod=new WebAssembly.Module(Uint8Array.from(atob(clients[name].code),c=>c.charCodeAt(0)));
      ensure(!WebAssembly.Module.imports(mod).length,'Unexpected WebAssembly import.');
      const app=new WebAssembly.Instance(mod).exports;
      states.set(name,{app,mem:new Uint8Array(app.memory.buffer)});
    }
    const {app,mem}=states.get(name);
    mem.set(input,app.request());
    const offset=app.run();
    return mem.slice(offset,offset+OUT);
  };
}
export function compareResult(rows,bytes,name){
  ensure(bytes.length===rows.length*OUT,'Incomplete results for '+name);
  const stats={cases:rows.length,mismatches:0,clean:0,one:0,two:0,sequence:0,stopped:0,missed:0,transient:0,stale:0,first:null};
  for(let i=0;i<rows.length;i++){
    const {group,id,input}=rows[i],out=bytes.subarray(i*OUT,(i+1)*OUT);
    const ref=oracle(input,name);
    if(!ref.every((x,j)=>out[j]===x)){
      stats.mismatches++;
      if(!stats.first)stats.first={id,expected:hex(ref),actual:hex(out)};
    }
    if(group==='sequence'){
      stats.sequence++;
      const expectedStop=/[THWR]{3}/.test(id);
      if(out[0])stats.stopped++;
      if(expectedStop&&!out[0])stats.missed++;
      if(!expectedStop&&out[0])stats.transient++;
    }else if(group==='stale')stats.stale=+(!!(out[4]&32));
    else if(group!=='control')stats[group]+=+(!!out[4]);
  }
  return stats;
}
export function receipt(model,platform,inputs,results){
  return {schema:'hub.sht31.replay/1',platform,base:model.base,adapter:model.adapter,inputs,
    clients:names.map(k=>({name:k,source:model.clients[k].source,...results[k]}))};
}
export function checkReceipt(model,saved,inputs,results){
  ensure(typeof saved?.platform==='string'&&/^(darwin|linux|qnx) (arm64|x86_64|aarch64le)$/.test(saved.platform),'Unrecognized build target.');
  ensure(JSON.stringify(receipt(model,saved.platform,inputs,results))===JSON.stringify(saved),'Source, harness, input or measured output changed.');
  return saved.platform;
}
