// Construct the intended LCD byte sequence independently from the sample's C code.
// "Before" is a reconstruction of complete instructions, never a physical display reading.
export function lcdStream(){
  const frames=[],writes=[],prefix=['811c9dc5'];
  let line0=' '.repeat(16),line1=line0,hash=2166136261;
  function emit(code,data,phase,line=null,column=null){
    const light=phase==='Setup'||phase==='Clear'?0:8;
    const bits=(data?1:0)|light,hi=(code&240)|bits,lo=((code&15)<<4)|bits;
    const bytes=[hi,hi|4,hi,lo,lo|4,lo];
    frames.push({code,data,bytes,phase,line,column,before:[line0,line1]});
    for(const byte of bytes){
      writes.push(byte);
      hash=Math.imul(hash^byte,16777619)>>>0;
      prefix.push(hash.toString(16).padStart(8,'0'));
    }
    const edit=s=>s.slice(0,column)+String.fromCharCode(code)+s.slice(column+1);
    if(data){if(line===0)line0=edit(line0);else line1=edit(line1)}
  }
  function draw(line,message,phase){
    emit(line?0xc0:0x80,false,phase,line);
    for(let i=0;i<16;i++)emit(message.charCodeAt(i),true,phase,line,i);
  }
  for(const cmd of [51,50,6,12,40,1])emit(cmd,false,'Setup');
  draw(0,'Hello, world!'.padEnd(16),'Greeting');
  const ring='C on QNX!'+' '.repeat(16);
  for(let round=1;round<=3;round++)for(let pos=0;pos<ring.length;pos++)
    draw(1,(ring+ring).slice(pos,pos+16),'Scroll '+round+' / '+(pos+1));
  emit(1,false,'Clear');
  if(writes.length!==7794)throw Error('LCD program layout changed.');
  return {frames,writes,prefix};
}
export function expectedWrite(stream,policy,at,end){
  const calls=policy==='stop'&&at?at:stream.writes.length;
  const exit=Number(!!end || (at!==0 && policy!=='cleanup'));
  return {calls,rejected:at,byte:at?stream.writes[at-1]:0,accepted:calls-Number(!!at),hash:stream.prefix[calls],
    cleanupCount:1,cleanup:end?-4:0,afterCleanup:0,exit};
}
export function parseHost(text){
  const m=/^(\d+) ([01]) (\d+) (\d+) (\d+) (\d+) ([a-f0-9]{8}) (\d+) (-?\d+) (\d+) (-?\d+)$/.exec(text);
  if(!m)throw Error('Malformed host observation.');
  const [at,end,calls,rejected,byte,accepted,,cleanupCount,cleanup,afterCleanup,exit]=m.slice(1).map(Number);
  const row={calls,rejected,byte,accepted,hash:m[7],cleanupCount,cleanup,afterCleanup,exit};
  if([at,calls,rejected,accepted,cleanupCount,afterCleanup].some(n=>!Number.isInteger(n)||n>8000)||
    byte>255||!Number.isSafeInteger(exit)||Math.abs(exit)>2147483648 || ![99,0,-4].includes(cleanup)||
    accepted!==calls-Number(rejected>0)||rejected>calls||afterCleanup>calls||
    (at>0&&at<=calls?rejected!==at:rejected!==0) || (!rejected&&byte!==0) ||
    (cleanupCount===0?cleanup!==99:cleanup!==(end?-4:0)))throw Error('Inconsistent host counters.');
  return {at,end,row};
}
export function firstDifference(row,expected){
  const labels={calls:'attempt count',rejected:'failure position',byte:'rejected byte',accepted:'accepted writes',hash:'write stream',
    cleanupCount:'cleanup count',cleanup:'cleanup status',afterCleanup:'write after cleanup',exit:'application return'};
  const k=Object.keys(labels).find(key=>row[key]!==expected[key]);
  return k?labels[k]+' expected '+expected[k]+', received '+row[k]:'';
}
