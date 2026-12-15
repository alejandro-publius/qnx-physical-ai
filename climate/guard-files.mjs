// Only known suite rows and verified baseline bytes can enter the C source.
// No source, string or observation from a returned scan becomes executable.
export function guardFiles(record,rows,raw,selection,variants,masks){
  if(!selection.length||raw.length!==56*rows.length||record.cases!==rows.length)
    throw Error('Incomplete guard inputs.');
  const ids=new Set();
  const trials=selection.map(i=>{
    const row=rows[i];
    if(!Number.isInteger(i)||!row||ids.has(i)||!/^[A-Za-z0-9. +]+$/.test(row.id))
      throw Error('Invalid guard fixture.');
    ids.add(i);
    const detected=variants.filter((_,bit)=>masks[i]&(1<<bit)).map(v=>v.source);
    return {index:i,id:row.id,detected};
  });
  const cases=trials.map(({id,index:i})=>'    {"'+id+'", {'+rows[i].input.join(',')+'}, {'+
    raw.subarray(i*56,(i+1)*56).join(',')+'}}');
  const metadata={schema:'hub.guard.selection/1',target:'QNX 8 x86_64 QEMU, simulated sensor',serial:record.serial,
    source:record.source,inputs:record.inputs,expected:record.expected,cases:record.cases,
    revisions:variants.map(({label,source,count,output})=>({label,source,count,output})),tests:trials};
  return {'vectors.h':'static const struct trial tests[] = {\n'+cases.join(',\n')+'\n};\n',
    'selection.json':JSON.stringify(metadata,null,2)+'\n'};
}
