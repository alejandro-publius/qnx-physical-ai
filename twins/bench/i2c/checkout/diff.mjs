// Apply one text diff to a caller-supplied map of pinned files. Never read a
// path, run a command, search for displaced context, or use Git index hints
// as evidence. The caller hashes the resulting source bytes independently.
export function applySampleDiff(sources,patch){
  const limit=262144;
  if(typeof patch!=='string'||!patch.length||patch.length>limit||new TextEncoder().encode(patch).length>limit)
    throw Error('Patch must be 1 to 262144 bytes of UTF-8 text.');
  if(/[\0\uFFFD\uD800-\uDFFF]/u.test(patch))throw Error('Invalid patch text. Use a UTF-8 source diff.');
  if(patch.includes('\r')){
    if(/\r(?!\n)|(^|[^\r])\n/.test(patch))throw Error('Mixed patch line endings.');
    patch=patch.replaceAll('\r\n','\n');
  }
  if(!patch.endsWith('\n'))throw Error('Incomplete patch. Include the final newline.');
  const lines=patch.slice(0,-1).split('\n'),files={...sources},seen=new Set();
  let i=0;
  const need=(ok,msg)=>{if(!ok)throw Error('Patch line '+(i+1)+'. '+msg)};
  const mail=/^From (?:[a-f0-9]{40}|[a-f0-9]{64}) Mon Sep 17 00:00:00 2001$/.test(lines[0]);
  if(mail){
    // A single git format-patch message may have a commit body and diffstat.
    const end=lines.indexOf(''),headers=lines.slice(1,end);
    need(end>1&&['From: ','Date: ','Subject: '].every(key=>headers.some(s=>s.startsWith(key)))&&
      !headers.some(s=>s.startsWith('Subject: [')&&/\d\/(?:[2-9]|\d{2,})\]/.test(s)),'Expected one patch email.');
    i=1;
    while(i<lines.length&&!lines[i].startsWith('diff --git ')){
      need(!/^(?:From |diff |--- |\+\+\+ |@@ |GIT binary patch|Binary files )/.test(lines[i]),'Ambiguous patch email.');
      i++;
    }
    need(i>end,'Missing patch email headers.');
  }
  const git=lines[i]?.startsWith('diff --git ');
  while(i<lines.length){
    if(mail&&lines[i]==='-- '){
      need(/^\d+\.\d+[\w.+() -]*$/.test(lines[i+1]||'')&&lines.slice(i+2).every(s=>s===''),'Unexpected email footer.');
      break;
    }
    const header=git?lines[i++]:null;
    if(git&&/^index [0-9a-f]{4,64}\.\.[0-9a-f]{4,64}(?: 100644)?$/.test(lines[i]))i++;
    const oldLabel=/^--- ([\w./-]+)(?:\t[^\t]*)?$/.exec(lines[i]);
    const newLabel=/^\+\+\+ ([\w./-]+)(?:\t[^\t]*)?$/.exec(lines[i+1]);
    need(oldLabel&&newLabel&&(!mail||git),'Expected matching text file headers. Renames, mode changes, binary and new files are unsupported.');
    const a=oldLabel[1],b=newLabel[1],path=a===b?a:a.slice(2);
    need((!git||header==='diff --git '+a+' '+b)&&(a===b||(a==='a/'+path&&b==='b/'+path)),'Conflicting patch paths.');
    need(path.split('/').every(p=>p&&p!=='.'&&p!=='..')&&Object.hasOwn(sources,path),'File outside the pinned sample set.');
    need(!seen.has(path),'Duplicate file in patch.');
    seen.add(path);
    i+=2;
    // Preserve the actual terminator on each line. The LCD sample has no
    // final LF. An explicit no-newline marker is required to touch that line.
    const old=sources[path].match(/[^\n]*\n|[^\n]+$/g)||[],out=[];
    let at=0;
    do{
      const h=/^@@ -([1-9]\d{0,5})(?:,([1-9]\d{0,5}))? \+([1-9]\d{0,5})(?:,([1-9]\d{0,5}))? @@(?: .*)?$/.exec(lines[i]);
      need(h,'Expected a unified text hunk with context.');
      const begin=Number(h[1])-1;
      need(begin>=at&&begin<old.length&&Number(h[3])===out.length+begin-at+1,'Overlapping or inconsistent hunk positions.');
      while(at<begin)out.push(old[at++]);
      let left=Number(h[2]||1),right=Number(h[4]||1),context=false,edit=false;
      i++;
      while(left||right){
        const line=lines[i];
        need(line!==undefined,'Truncated hunk.');
        const tag=line[0]||' ';
        need(tag===' '||tag==='+'||tag==='-','Expected a context, insertion or removal line.');
        const missing=lines[i+1]==='\\ No newline at end of file';
        const value=line.slice(1)+(missing?'':'\n');
        need(value.length,'Empty unterminated line.');
        if(tag!=='+'){
          need(left>0&&old[at]===value,'Hunk does not match the pinned source.');
          at++;left--;
        }
        if(tag!=='-'){
          need(right>0,'Too many lines in the result hunk.');
          out.push(value);right--;
        }
        if(tag===' ')context=true;else edit=true;
        i+=missing?2:1;
      }
      need(context&&edit,'Each hunk must have both context and a change.');
    }while(lines[i]?.startsWith('@@ '));
    while(at<old.length)out.push(old[at++]);
    need(out.every((s,j)=>j===out.length-1||s.endsWith('\n')),'Misplaced no-newline marker.');
    files[path]=out.join('');
    need(files[path]!==sources[path],'Patch leaves a file unchanged.');
  }
  need(seen.size,'Missing file patch.');
  return files;
}
