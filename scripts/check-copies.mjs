// Read ordinary files only. A candidate tree is data, never a build directory.
import {closeSync,constants,fstatSync,lstatSync,opendirSync,openSync,readSync,realpathSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {keys,file} from '../twins/bench/i2c/selection/plan.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {copyPath,planFieldCopies} from '../twins/bench/i2c/checkout/copies.mjs';

const usage=[
  'node scripts/check-copies.mjs DIRECTORY [--patch NEW.patch]',
  'Check the eleven QNX I²C sample inputs and three pinned VAct caller variants.',
  'Review only. The scanner never builds a project or applies a patch.',
  'Limits per scan · 10,000 entries · 128 eligible files · 256 KiB per file.',
  'Exit 0 for a proposal, 1 when no patch is available, 2 for input, scan or output errors.'
].join('\n');
const maxBytes=256*1024;
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});

// Bound the read even if an initially small file grows during the scan.
function readCandidate(path,skips){
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const info=fstatSync(fd);
    if(!info.isFile()){skips.special++;return null}
    if(info.size>maxBytes){skips.large++;return null}
    const data=Buffer.allocUnsafe(maxBytes+1);
    let size=0;
    while(size<data.length){
      const n=readSync(fd,data,size,data.length-size,null);
      if(!n)break;
      size+=n;
    }
    if(size>maxBytes){skips.large++;return null}
    try{
      const text=decoder.decode(data.subarray(0,size));
      if(!text.includes('\0'))return text;
    }catch{/* Invalid UTF-8 is an unmatched input. */}
    skips.binary++;
    return null;
  }finally{closeSync(fd)}
}

function scan(root){
  const path=resolve(root);
  if(!lstatSync(path,{throwIfNoEntry:false})?.isDirectory())
    throw Error('Choose a local directory. A link cannot be the scan root.');
  const base=realpathSync(path),pending=[''],files=new Map();
  const skips={links:0,hidden:0,special:0,other:0,large:0,binary:0};
  let entries=0;
  while(pending.length){
    const prefix=pending.pop(),folder=join(base,prefix);
    if(realpathSync(folder)!==folder||!lstatSync(folder).isDirectory())throw Error('Directory changed during scan.');
    const dir=opendirSync(folder);
    try{
      for(let entry;(entry=dir.readSync())!==null;){
        if(++entries>10000)throw Error('Scan exceeds 10,000 entries. Select a smaller directory.');
        if(entry.isSymbolicLink()){skips.links++;continue}
        if(entry.name.startsWith('.')){skips.hidden++;continue}
        if(entry.name.includes('\uFFFD')){skips.other++;continue}
        const relative=prefix?prefix+'/'+entry.name:entry.name;
        if(entry.isDirectory()){pending.push(relative);continue}
        if(!entry.isFile()){skips.special++;continue}
        if(!copyPath(relative)){skips.other++;continue}
        if(files.size>=128)throw Error('Scan exceeds 128 eligible files. Select a smaller directory.');
        const source=join(base,relative);
        if(realpathSync(source)!==source)throw Error('Input changed during scan.');
        files.set(relative,readCandidate(source,skips));
      }
    }finally{dir.closeSync()}
  }
  return {entries,skips,files};
}

async function main(args){
  const [directory,option,output]=args;
  if(args.length===1&&directory==='--help'){console.log(usage);return}
  if(!directory||directory.startsWith('-')||
     !(args.length===1||args.length===3&&option==='--patch'&&output&&!output.startsWith('-')))throw Error(usage);
  if(output&&lstatSync(output,{throwIfNoEntry:false}))throw Error('Choose a new patch file. Existing paths and links are never replaced.');
  const {entries,skips:s,files}=scan(directory);
  const {sources}=inputs(),original=Object.fromEntries(keys.map(k=>[file(k),sources[k]]));
  const {patch,matches,unmatched,variants,withheld}=await planFieldCopies(checkoutModel(),original,diff,files,sha);
  if(patch&&output)writeFileSync(output,patch,{flag:'wx',mode:0o600});
  console.log('QNX I²C · review only. No downstream program was compiled, executed or tested.');
  console.log('Entries '+entries+' · Eligible files '+files.size+' · Matching libraries '+matches.length+' · Unmatched libraries '+unmatched.length);
  console.log('Skipped · Links '+s.links+' · Hidden entries '+s.hidden+' · Special files '+s.special+' · Other paths '+
    s.other+' · Oversized files '+s.large+' · Binary or invalid UTF-8 files '+s.binary);
  for(const match of matches){
    console.log('Match · '+match.path);
    console.log('  Exact sample clients ('+match.clients.length+') · '+(match.clients.join(', ')||'none identified'));
    const variant=variants.find(v=>v.library===match.path);
    const skipped=withheld.find(v=>v.library===match.path);
    if(variant)console.log('  Exact VAct caller and both headers · '+variant.caller+' line '+variant.line);
    if(skipped)console.log('  Caller edit withheld · '+skipped.caller+' · '+skipped.reason);
    console.log('  Additional caller changes ('+match.fixes.length+') · '+(match.fixes.join(', ')||'none'));
  }
  for(const path of unmatched)console.log('Unmatched · '+path);
  if(!patch){console.log('No patch available. No files written.');process.exitCode=1;return}
  console.log('The proposal changes cleanup and recovery in each matched library. Review other callers separately.');
  if(variants.length)console.log('VAct caller changes ('+variants.length+') preserve CRLF. Use git -c core.whitespace=cr-at-eol apply --check --whitespace=error on a clean copy.');
  console.log(output?'Patch written. Review it against a clean copy before applying.':
    'Patch available. Use --patch NEW.patch to save it. No files written.');
}

try{await main(process.argv.slice(2))}
catch(error){
  console.error(error.code?'Could not scan or write the new patch. Check file permissions and directories.':error.message);
  process.exitCode=2;
}
