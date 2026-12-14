// Store small, generated UTF-8 text files as a deterministic ZIP, offline.
export function pack(files) {
  const chunks=[],directory=[],encoder=new TextEncoder();
  let offset=0;
  function bytes(size,...words) {
    const b=new Uint8Array(size), view=new DataView(b.buffer);
    for(const [at,n,wide] of words) {
      if(wide)view.setUint32(at,n,true);
      else view.setUint16(at,n,true);
    }
    return b;
  }
  for(const path of Object.keys(files).sort()){
    if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.startsWith('/')||path.includes('..'))throw Error('Invalid kit path');
    const name=encoder.encode(path), text=encoder.encode(files[path]);
    let crc=-1;
    for(const octet of text){
      crc^=octet;
      for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const h=bytes(30,[0,0x04034b50,1],[4,20],[6,0x800],[12,33],[14,~crc,1],[18,text.length,1],[22,text.length,1],[26,name.length]);
    const c=bytes(46,[0,0x02014b50,1],[4,0x0314],[38,0o100644*65536,1],[42,offset,1]);
    c.set(h.slice(4),6);
    directory.push(c,name);
    chunks.push(h,name,text);
    offset+=h.length+name.length+text.length;
  }
  const count=directory.length/2;
  const end=bytes(22,[0,0x06054b50,1],[8,count],[10,count],[12,directory.reduce((n,c)=>n+c.length,0),1],[16,offset,1]);
  return new Blob([...chunks,...directory,end],{type:'application/zip'});
}
