// Shared by the browser and tests. The outcome never authenticates the submitter.
// Only known inputs and ordered, complete records may inherit matching coverage.
export function checkConsole(text,plans,table){
  if(typeof text!=='string'||text.length>1048576)throw Error('Choose a console log under 1 MiB.');
  const lines=text.replaceAll('\r','').split('\n');
  const index=lines.map((line,i)=>/^HUB-(?:START|END)(?: |$)/.test(line)?i:-1).filter(i=>i>=0);
  if(index.length!==2)throw Error('Expected one complete guest boot.');
  const header=lines[index[0]].match(/^HUB-START ([a-f0-9]{32}) ([a-f0-9]{64})$/);
  if(!header||lines[index[1]]!=='HUB-END '+header[1])throw Error('The start and end identifiers differ.');
  const plan=plans.find(p=>p.id===header[2]);
  if(!plan)throw Error('The input digest differs from both restart schedules.');
  if(lines[index[0]+1]!=='QNX 8.0.0 x86_64')throw Error('Expected the QNX 8.0.0 x86_64 target.');
  const data=lines.slice(index[0]+2,index[1]),expected=new Map();
  for(const {mask,rows} of table)for(const row of rows)for(const mode of [0,1]){
    const key=plan.compact?row.bin+' '+mode:mask+' '+row.bin+' '+mode;
    const reference=row.raw[mode];
    if(!expected.has(key))expected.set(key,{reference,mask,bin:row.bin,mode,id:row.id});
    else if(plan.compact&&expected.get(key).reference.split(' ').slice(1).join(' ')!==reference.split(' ').slice(1).join(' '))
      throw Error('The full run disagrees across repeated inputs.');
  }
  if(data.length!==expected.size)throw Error('Expected '+expected.size+' app rows. Received '+data.length+'.');
  let i=0;
  for(const {reference,mask,mode,id} of expected.values()){
    const actual=data[i++];
    if(actual!==reference) {
      const cols=['edit mask','binary','scenario','type','sample','requests','close error','cleanup','app return',
        'cached handle','mutex','next byte','read status','final cleanup','process exit'];
      const words=actual.split(' '),idx=reference.split(' ').findIndex((v,k)=>v!==words[k]);
      const why=words.length===cols.length&&idx>=0?cols[idx]:'row format';
      throw Error('Row '+i+' differs in '+why+' for sample '+id+', mask '+mask+', '+(mode?'service exit':'clean close')+'.');
    }
  }
  return {token:header[1],included:plans.some(p=>p.token===header[1]),runs:i,total:table.length*14};
}
