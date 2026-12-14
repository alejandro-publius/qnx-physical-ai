import {replay} from './model.mjs';

export const source = 'https://github.com/jeerun/ECG-Replay-Lab/blob/1d56a57fb2f3b6c791439512f615e907fe4251ee/evidence/';
export const checksums = {
  'host':'940d85fff485e89b54314f04971c3c94806583db205d5fe6b167d75bd604ad05',
  '1':'928c577c2729f103bffb5a00823f53f8ce6a7235b5b5a036c8c6b24002c2ebc5',
  '2':'1c23e28ad74f4c217a6feb3202e05486e86557125269005a3630e1fe64107817'
};

// Independent reader of the original two-request data, no external scripts or code.
// Check all actions and votes, including pulse resets between operations.
export function compareCapture(text) {
  const invalid=()=>{throw Error('Expected a complete ECG pulse-race recording with 22 consistent orders.')};
  if(typeof text!=='string'||text.length>16384) invalid();
  const lines=text.replaceAll('\r\n','\n').trimEnd().split('\n');
  if(lines[0]==='SYSTEM QNX 8.0.0 x86pc') {
    lines.shift();
    if(!/^ELF [a-f0-9]{64}$/.test(lines.shift()))invalid();
  }
  const mode=lines.shift();
  if(!/^RACE1 (HOST 0 0 0 0|QNX [12] 1 2 3)$/.test(mode)) invalid();
  const orders=new Set(),failures=[0,0,0];
  for(let id=1;id<=22;id++){
    const row=lines.shift()?.split(' ');
    if(!row||row.length!==3||row[0]!=='ORDER'||row[1]!==String(id))invalid();
    const code=row[2];
    if(code.replace(/[DKNT]/g,'')!=='COF'||code.replace(/[COF]/g,'')!=='DKNT')invalid();
    const trace='P'+code.replace(/[COF]/g,'P').replace(/[DKNT]/g,'R');
    const {frames}=replay(trace,2);
    orders.add(trace);
    const bad=[false,false,false];
    frames.slice(1).forEach((f,i)=>{
      const votes=f.votes?f.votes.slice(0,3).map(Number):[0,0,0];
      const pulse=['Receive','Check'].includes(f.action)?f.id+40:0;
      const expected=Number(f.expected);
      if(['STEP',code[i],f.live+40,+f.open,pulse,...votes,expected,expected].join(' ')!==lines.shift())invalid();
      if(f.votes)votes.forEach((v,k)=>{if(v!==expected)bad[k]=true});
    });
    bad.forEach((v,k)=>{if(v)failures[k]++});
  }
  if(orders.size!==22||lines.shift()!=='RESULT 22 0'||lines.length)invalid();
  return {mode,orders:orders.size,checks:orders.size*2,failures};
}
