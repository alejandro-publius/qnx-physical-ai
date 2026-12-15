// A saved repair is an exact source change and its observations. Both the
// browser and CLI recompute it from the receiver's own checkout model.
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';
import {bindPatchResult} from '../twins/bench/i2c/checkout/return.mjs';
import {requireCheck as check} from '../twins/bench/i2c/checkout/judge.mjs';
import {appendFiles} from './append.mjs';

export async function digest(text) {
  const bytes=typeof text==='string' ? new TextEncoder().encode(text) : text;
  const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}

export function samplePatch(library,selection) {
  if(selection==='sensor') return library.sensor;
  check(Number.isInteger(selection) && selection>=0 && selection<=63,'Unknown sample change.');
  const prefix = selection&32 ? (selection&1 ? library.pair : library.retry) : '';
  const mask=selection&32 ? selection & 30 : selection;
  return prefix + library.edits.filter((_,i)=>mask & (1<<i)).join('');
}

export async function reviewRepair(library,patch,packet=null) {
  const {model,original}=library;
  const tree=patch==='' ? original : applySampleDiff(original,patch);
  const impact=await assessImpact(model,original,tree,digest);
  const result=packet && await bindPatchResult(model,impact,packet,digest);
  const checks=impact.apps.map((app,i)=>{
    const rows=result?.guest ? result.apps[i].results : app.after.rows;
    return {id:app.id,name:app.name,rows,inputs:app.after.inputs,binary:app.after.binary,
      passed:rows.length===2 ? rows.every(r=>r.pass) : null};
  });
  const known=checks.filter(x=>x.passed!==null).length;
  const passed=checks.filter(x=>x.passed).length;
  const ready=checks.length===7 && passed===7 && (!result || result.guest);
  return {impact,result,checks,known,passed,ready};
}

// Unknown inputs require a separate QNX record. A host run never fills a
// missing row. Trust in an independent test must come from the maintainer.
export async function propose(library,head,patch,packet=null) {
  packet=structuredClone(packet);
  const review=await reviewRepair(library,patch,packet);
  check(!packet || review.result.guest,'A host run cannot supply missing QNX evidence.');
  check(review.known===7,'Missing QNX evidence for the changed source.');
  check(review.ready,'All seven programs need a clean control, an error exit and a successful next read.');
  const {basis,target,kernel,compiler,before,after}=review.impact;
  check(!head.sources.includes(after.source),'This source is already in the release history.');
  check(!head.count || patch!==samplePatch(library,63),'The callers-only example would remove a later edit. Start from your latest version.');
  const data={
    schema:'hub.sample-repair/1', project:library.project, upstream:library.upstream,
    revision:head.count+1, parent:head.digest, target,kernel,compiler,basis,
    original:before.source, source:after.source, patch, record:packet,
    observations:review.checks.map(app=>({
      id:app.id, inputs:app.inputs, archiveBinary:app.binary, rows:app.rows.map(r=>r.raw),
    })),
  };
  return {data,digest:await digest(JSON.stringify(data))};
}

export const emptyHead=()=>({count:0,digest:null,sources:[]});
export function advance(head,proposal) {
  return {count:head.count+1,digest:proposal.digest,sources:[...head.sources,proposal.data.source]};
}
export async function verifyRepair(library,head,proposal,localRun=null) {
  const snapshot=structuredClone(proposal);
  const p=snapshot?.data;
  check(p?.schema==='hub.sample-repair/1' && typeof p.patch==='string','Choose an exported repair.json or a Hub repair kit.');
  check(p.project===library.project && p.upstream===library.upstream,'The project or upstream revision differs.');
  check(p.revision===head.count+1 && p.parent===head.digest,'The release history changed. Review against the current version.');
  check(['target','basis','kernel','compiler'].every(key=>p[key]===library.model[key]),'The target, compiler or test suite differs.');
  // An attached guest log can describe what happened, but it is not its
  // own authority. Only a pinned recording or a separately provided copy
  // approved by the local maintainer may extend the archive.
  if(p.record) {
    const bundled = p.patch===library.sensor && p.record.digest===library.qnx.digest;
    const trusted=bundled ? library.qnx : localRun;
    check(trusted && JSON.stringify(p.record)===JSON.stringify(trusted),
      'This QNX run needs a matching, independently trusted record from the maintainer.');
  }
  const expected=await propose(library,head,p.patch,p.record);
  check(JSON.stringify(expected)===JSON.stringify(snapshot),'The source, observations or repair digest changed.');
  return expected;
}

export function proposalFor(library,head,kind) {
  check(kind==='callers' || kind==='sensor','Choose a verified repair.');
  const sensor=kind==='sensor';
  return propose(library,head,samplePatch(library,sensor?'sensor':63),sensor?library.qnx:null);
}

// Do not extract a submitted archive or run anything supplied by it.
// Rebuild the expected kits from the receiver's own trusted bytes. The CLI
// can also review independent changes in the text format.
export async function openRepair(library,head,file,loadKit) {
  check(file.size>0 && file.size<=2*1024*1024,'Open a non-empty repair kit of at most 2 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes[0]===80 && bytes[1]===75) {
    const base=await loadKit();
    for(const kind of ['callers','sensor']) {
      if(kind==='callers' && head.count)continue;
      const patch=samplePatch(library,kind==='callers'?63:'sensor');
      const review=await reviewRepair(library,patch);
      if(head.sources.includes(review.impact.after.source))continue;
      const proposal=await proposalFor(library,head,kind);
      const kit=repairKit(base,proposal);
      if(kit.size===bytes.length) {
        const expected=new Uint8Array(await kit.arrayBuffer());
        if(bytes.every((b,i)=>expected[i]===b))return {kind,proposal};
      }
    }
    throw Error('This kit differs from the current version, was already accepted or changed in transit. Check repair.json with the CLI.');
  }
  check(file.size<=512*1024,'A repair record must be at most 512 KiB.');
  let proposal;
  try { proposal=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
  catch { throw Error('Choose a Hub repair ZIP or its repair.json file.'); }
  proposal=await verifyRepair(library,head,proposal);
  for(const kind of ['callers','sensor']) {
    if(proposal.data.patch===samplePatch(library,kind==='callers'?63:'sensor') &&
      proposal.digest===(await proposalFor(library,head,kind)).digest)return {kind,proposal};
  }
  throw Error('This change needs local review. Use node hub.mjs inspect-repair with the original repair.json.');
}

export function repairKit(bytes,proposal) {
  const p=proposal.data;
  const handoff={schema:'hub.handoff/1',base:p.original,basis:p.basis,candidate:p.source,
    kind:'proposal',record:p.record?.digest??null};
  const review=[
    '# Check the Raspberry Pi sample repair','',
    'Run `node scripts/review-patch.mjs --recheck` in this extracted folder with Node.js 22.14+ and Git.',
    'Use a trusted copy of the verifier. The code review does not compile the patch.','',
    'The device service stops just before close. All seven programs must report the error,',
    'keep a clean close successful and allow the test harness to read byte 73 from a replacement service.',
    'These are recorded QNX 8 x86-64 QEMU tests with a simulated I²C bus. Physical hardware is untested.','',
    'Apply proposal.patch only to '+p.project+' at '+p.upstream+'.',
    'Local version '+p.revision+' follows '+(p.parent || 'the pinned upstream source')+'.',
    'This is a complete patch against upstream, even after a local release.','',
    'To review in an independent copy of QNX Hub, open the project and select Open repair kit.',
    'For the CLI, run `node hub.mjs inspect-repair /path/to/repair.json` in that copy.',
    'Acceptance is a separate local decision. No upstream project is updated.','',
    'The reference library fixes use the I²C changes from Mohit242-bit’s PR #3 and alejandro-publius’s PR #13.',
    'The sensor example keeps the CRC from Mohit242-bit’s PR #4. Hub adds a limit on consecutive failures.',
    'See https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/4 and checkout/NOTICE.md.',
    'Keep the sample Apache-2.0 licence and the original driver notices.',
    ...(p.record ? ['The separate QNX record covers the changed sources. Inspect returned.json.'] : []),'',
  ].join('\n');
  const files=[['review.md',review],['handoff.json',JSON.stringify(handoff)+'\n'],
    ['proposal.patch',p.patch],['repair.json',JSON.stringify(proposal,null,2)+'\n']];
  if(p.record)files.push(['returned.json',JSON.stringify(p.record)+'\n']);
  return appendFiles(bytes,files);
}
