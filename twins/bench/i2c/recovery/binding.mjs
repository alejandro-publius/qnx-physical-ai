// Same comparison in the offline page and the CLI. A request is local to one reviewer.
export const identity = {
  version: 'hub.samples.v1',
  commit: '4d3db29046f3a732508f976bcb94970326838aba',
  target: 'QNX 8.0.0 x86_64',
  kernel: '2026/10/30-09:10:05EDT',
  compiler: 'qcc -Vgcc_ntox86_64 GCC 12.2.0'
};
export function requireMatch(test,message) { if (!test) throw Error(message) }
export function passesClient(row){
  return row.normal===0 && row.clean===0 && row.controlRead===73 && row.error===-4 &&
    row.failure===1 && row.lock===0 && row.cached===0 && row.next===73;
}
export function smallest(table,i){
  const cost=m=>m.toString(2).replaceAll('0','').length;
  const good=table.filter(x=>passesClient(x.rows[i])).map(x=>x.mask).sort((a,b)=>cost(a)-cost(b)||a-b);
  requireMatch(good.length>0 && good.every(m=>(m&good[0])===good[0]),'No unique smallest edit set.');
  return good[0];
}
export function issueRun(spec,token){
  requireMatch(/^[0-9a-f]{32}$/.test(token),'Expected a 128-bit request.');
  return {...spec,token};
}
export function checkIssued(text,request,table,decode) {
  requireMatch(typeof text==='string' && text.length<=1048576,'Select a serial log under 1 MiB.');
  const lines=text.replaceAll('\r','').split('\n');
  const marks=lines.flatMap((s,i)=>/^HUB-(?:START|END)(?: |$)/.test(s)?[i]:[]);
  requireMatch(marks.length===2,'Expected one complete boot.');
  const block=lines.slice(marks[0],marks[1]+1);
  const header=block[0]?.split(' ');
  requireMatch(request && header?.[1]===request.token,'Unissued token. Use a fresh request from this page.');
  requireMatch(block[0]==='HUB-START '+request.token+' '+request.id,'Run plan digest differs.');
  requireMatch(block.at(-1)==='HUB-END '+request.token,'End token differs.');
  requireMatch(block[1]===request.target,'QNX target differs.');
  requireMatch(block[2]==='KERNEL '+request.kernel,'Kernel build (uname -v) differs.');
  requireMatch(block[3]==='COMPILER '+request.compiler,'Toolchain differs. Expected '+request.compiler+'.');
  requireMatch(block[4]==='GUEST cpus='+request.cpus+' parent=10','Guest CPU count or base priority differs.');
  let load=null,first=5,last=-1;
  if(request.cpus===4){
    requireMatch(block[5]==='LOAD START FIFO 12','Missing FIFO worker at priority 12.');
    const m=/^LOAD END cycles=([1-9]\d{0,4}) ms=([1-9]\d{0,5})$/.exec(block.at(-2));
    requireMatch(m && +m[1]<=30000 && +m[2]<=210500 && +m[1]*5<=+m[2],'Missing or inconsistent load counters.');
    load={cycles:+m[1],ms:+m[2]};first++;last--;
  }
  const rows=block.slice(first,last);
  const normalized=[block[0],block[1],...rows,block.at(-1)].join('\n');
  const result=decode(normalized,[{id:request.id,compact:true}],table);
  const relevant=rows.filter(row=>Number(row.split(' ')[4])===request.sample);
  return {token:request.token,count:result.runs,selected:relevant.length,rows:relevant,load,block:block.join('\n')+'\n'};
}
export function buildList(text,observer){
  requireMatch(typeof text==='string' && text.length<8192,'Invalid build manifest.');
  const files=['-env','-bus',...Array.from({length:44},(_,i)=>i)].map(n=>'src/bin/hub-case'+n);
  files.push('src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk');
  const names=new Set(files),out={};
  for(const line of text.trimEnd().split('\n')){
    const pair=/^([0-9a-f]{64})  (\S+)$/.exec(line);
    requireMatch(pair && names.delete(pair[2]),'Unexpected or repeated build artifact.');
    out[pair[2]]=pair[1];
  }
  requireMatch(!names.size && out['src/observe.sh']===observer,'Incomplete build or a different observer.');
  return out;
}
export function reviewSession(request,table,decode,reference){
  requireMatch(typeof reference==='string' && reference.trim().split('\n').length===46,'Missing executable references.');
  let done=false,bound=null;
  return {
    bind(seal,observer,inputs){
      requireMatch(!done && !bound,'This request already has a build.');
      requireMatch(seal?.token===request.token && seal.id===request.id,'Build belongs to a different request.');
      requireMatch(inputs===seal.inputs,'Source manifest differs.');
      const names=buildList(seal.build,observer);
      const executables=Object.keys(names).filter(n=>n.startsWith('src/bin/')).sort().map(n=>names[n]+'  '+n+'\n').join('');
      requireMatch(executables===reference,'Executable SHA-256 differs from the pinned build.');
      bound={disk:names['output/disk-qemu.vmdk'],ifs:names['output/ifs.bin']};
      return {...bound};
    },
    accept(text){
      requireMatch(!done,'Request already used. Issue a new request.');
      const result=checkIssued(text,request,table,decode);
      requireMatch(bound,'Load build.json from this run first.');
      done=true;
      return {...result,...bound};
    }
  };
}
