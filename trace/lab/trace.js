// Audit a normalized application trace, never a device protocol. Pure text only.
function auditTrace(text, engine) {
  if (typeof text !== 'string' || text.length > 8192) throw Error('Choose an event log up to 8 KiB.');
  const lines = text.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
  if(!lines.length || lines.length>128) throw Error('Use 1 to 32 complete requests.');
  const tags=[], observed=[], ids=[];
  let p='', word='';
  for(const [k,line] of lines.entries()){
    const m=/^(OPEN|CLOSE|TAKE|CHECK) ([1-9][0-9]?)(?: ([0-3]))?(?: ([0-3]))?$/.exec(line);
    const bad=()=>{throw Error('Invalid event at line '+(k+1)+'. Compare the example format.')};
    if(!m)bad();
    const [,cmd,id,a,b]=m;
    if(cmd==='OPEN'){
      if(+id!==tags.length+1 || !['1','2'].includes(a) || b===undefined)bad();
      p+=a;tags.push(+b);
    }else if(cmd==='CHECK'){
      if(!['0','1'].includes(a) || b!==undefined)bad();
    }else if(a!==undefined)bad();
    observed.push(cmd==='CHECK'?+a:null); ids.push(+id);
    word+=({OPEN:'O',CLOSE:'C',TAKE:'D',CHECK:'K'})[cmd];
  }
  if(!p.length || word.length!==4*p.length)throw Error('Each request needs one open, close, take and check.');
  const rows=engine.replay(engine.config(p),word);
  const checks=[];
  for(const [k,t] of rows.entries()){
    if(t.id!==ids[k])throw Error('Order differs at line '+(k+1)+'. Expected R'+t.id+' in this queue model.');
    if(!t.result)continue;
    const expected=+t.result.expected;
    checks.push({step:t.step,from:t.id,active:t.s.open?t.s.i:null,tag:tags[t.id-1],
      current:t.s.open?tags[t.s.i-1]:null,expected,observed:observed[k],modeled:+t.result.reserved});
  }
  return {p,word,checks,wrong:checks.filter(v=>v.observed!==v.expected).length,
    missed:checks.filter(v=>v.expected&&!v.observed).length,
    replayWrong:checks.filter(v=>v.modeled!==v.expected).length};
}
function exampleTrace(engine,report) {
  const [p,word]=report.samples[1];
  return engine.replay(engine.config(p),word).map(t=>{
    const cmd=({O:'OPEN',C:'CLOSE',D:'TAKE',K:'CHECK'})[t.e];
    return cmd+' '+t.id+(t.e==='O'?' '+t.item.p+' '+t.item.raw:t.e==='K'?' '+Number(t.result.raw):'');
  }).join('\n')+'\n';
}
