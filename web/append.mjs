// Append selected text files to Hub's existing uncompressed ZIP.
// Static paths and contents originate only from the included release.
export function appendSelection(original,request,patch,reviewPage,comparison) {
  const entries=[['change.patch',patch],['request.json',JSON.stringify(request,null,2)+'\n']];
  if(reviewPage)entries.push(['Start-Here.html',reviewPage]);
  if(comparison)entries.push(['comparison.json',JSON.stringify(comparison,null,2)+'\n']);
  return appendFiles(original,entries);
}
export function appendFiles(original,entries) {
  const word=(v,n)=>Array.from({length:n},(_,i)=>(v>>>(8*i))&255);
  const u16=v=>word(v,2), u32=v=>word(v,4);
  const crc=data=>{
    let sum=-1;
    for(const b of data){
      sum^=b;
      for(let i=0;i<8;i++)sum=(sum>>>1)^((sum&1)?0xedb88320:0);
    }
    return ~sum;
  };
  const end=original.length-22,dv=new DataView(original.buffer,original.byteOffset,original.length);
  if(dv.getUint32(end,true)!==0x06054b50)throw Error('Unexpected kit format.');
  const start=dv.getUint32(end+16,true), count=dv.getUint16(end+10,true);
  let offset=start;
  const blocks=[original.slice(0,start)],catalog=[original.slice(start,end)];
  const encode=s=>new TextEncoder().encode(s);
  for(const [file,content] of entries){
    const name=encode(file),body=encode(content);
    const fields=[...u16(20),...u16(0),...u16(0),...u16(0),...u16(33),
      ...u32(crc(body)),...u32(body.length),...u32(body.length),...u16(name.length),...u16(0)];
    const header=Uint8Array.from([...u32(0x04034b50),...fields,...name]);
    catalog.push(Uint8Array.from([...u32(0x02014b50),...u16(0x0314),...fields,
      ...u16(0),...u16(0),...u16(0),...u32(0o100644*65536),...u32(offset),...name]));
    blocks.push(header,body);
    offset+=header.length+body.length;
  }
  const finish=Uint8Array.from([...u32(0x06054b50),...u32(0),...u16(count+entries.length),...u16(count+entries.length),
    ...u32(catalog.reduce((sum,a)=>sum+a.length,0)),...u32(offset),...u16(0)]);
  return new Blob([...blocks,...catalog,finish],{type:'application/zip'});
}
