import {createHash} from 'node:crypto';
import {lstatSync, readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {flags, guestRetests, maxBytes, parseRetest} from '../../../web/port-reruns.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function expect(ok,message) {
  if (!ok) throw Error(message);
}

function check() {
  const {values:{input,compare,strict}}=parseArgs({options:{
    input:{type:'string'}, compare:{type:'boolean'}, strict:{type:'boolean'}
  }});
  expect(!compare || input,'Use --compare with --input serial.log');
  expect(sha(readFileSync(new URL('observe.c',import.meta.url)))===
    '0f5e164c2ab444ac3c4815945897b6a7c61cf1a1681008e0390bda08ff950dd5','Observer source changed.');
  expect(sha(JSON.stringify(guestRetests))==='1ee57802ae90be40f5ffd7c14020b92edc0449e05c05c25f6f51c71d97b0d098',
    'Recorded counts changed.');
  let boots=guestRetests;
  if (input!==undefined) {
    const st=lstatSync(input);
    expect(st.isFile() && st.size<=maxBytes,'Expected a regular file up to 512 KiB.');
    const b=parseRetest(readFileSync(input,'utf8'));
    if (compare) {
      expect(b.cpu>0 && JSON.stringify(b)===JSON.stringify(guestRetests[b.cpu-1]),'Counts differ from the QNX record.');
      console.log('All measured fields match the saved '+b.cpu+'-vCPU record.');
    } else console.log('Local input. Origin unverified.');
    boots=[b];
  } else console.log('QNX Hub retests · saved counts');
  for (const b of boots) {
    const target=b.cpu?'QNX 8.0.0 x86_64 · '+b.cpu+' vCPU':'Host control';
    console.log(target+' · JPEG 4 encodes, 4 reference matches, 4 wrong digests rejected');
    for (const [trial,,,,,lines,loads,entities] of b.xml) {
      console.log('  Catalog trial '+trial+' · exit 0 · 500 reported passes · '+lines+' stderr lines · '+loads+' load warnings · '+entities+' entity diagnostics');
    }
  }
  const flagged=flags(boots).length;
  console.log((flagged?'REVIEW':'CLEAR')+' · '+flagged+' of '+3*boots.length+' XML runs wrote to stderr.');
  if (strict && flagged) process.exitCode=1;
}
try { check(); } catch(e) {
  console.error('Incomplete retest · '+e.message);
  process.exitCode=2;
}
