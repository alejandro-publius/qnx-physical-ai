// Run with Node or VS Code's built-in JavaScript debugger.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { replay, policies } from './model.mjs';
const {trace,slots,step,policy}=JSON.parse(readFileSync(new URL('selection.json',import.meta.url),'utf8'));
const { frames }=replay(trace,slots);
const bad=f=>f.votes && f.votes[policy]!==f.expected;
const rl=createInterface({input:process.stdin,output:process.stdout});
let cursor=step-1;
try {
  while(true) {
    const current=frames[cursor];
    const decision=current.votes?.[policy]??null;
    const repaired=current.votes?.[3]??null;
    console.log('Step',cursor+1,policies[policy],{current,decision,repaired});
    debugger; // Inspect the snapshot in VS Code. Continue to enter the next command.
    const key=await rl.question('[b]ack / [n]ext / [f]irst error / [q]uit / step number > ');
    if(key==='q')break;
    let dest=key==='b'?cursor-1:key==='f'?frames.findIndex(bad):key==='n'?cursor+1:Number(key)-1;
    if(Number.isInteger(dest)&&frames[dest]) cursor=dest;
    else console.log('No matching step');
  }
}finally{rl.close()}
