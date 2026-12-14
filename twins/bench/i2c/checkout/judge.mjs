// Shared by the CLI and the offline reviewer. Reports never supply pass flags.
const hashOK=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const exact=(o,keys)=>o && typeof o==='object' && !Array.isArray(o) &&
  JSON.stringify(Object.keys(o).sort())===JSON.stringify(keys.split(' ').sort());
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function requireCheck(value,reason){if(!value)throw Error(reason)}

export function inspectRow(raw,app,fault) {
  const label=app.name+(fault?' · failed close':' · control');
  requireCheck(typeof raw==='string' && raw.length<=110 && /^APP( (?:0|-?[1-9]\d{0,5})){11}$/.test(raw),
               label+' has an invalid observation.');
  const [id,calls,err,cleanup,rc,cached,lock,next,retry,last,exit]=raw.slice(4).split(' ').map(Number);
  const check=(v,s)=>requireCheck(v,label+' · '+s);
  check(id===app.id && calls>0 && calls<=10000,'wrong client or transfer count');
  check(err===(fault?9:0),'the requested close condition was not observed');
  check((cached===0||cached===1) && (lock===0||lock===16),'invalid descriptor or mutex');
  check(rc===exit && (rc===0||rc===1),'unexpected process exit');
  check(cleanup===0||cleanup===-4,'unexpected library result');
  check((cached||lock)?next===0&&retry===99&&last===99:next===73&&!retry&&!last,
        'inconsistent follow-up read');
  const issues=[];
  if(calls!==app.calls)issues.push('Transfer count changed from '+app.calls+' to '+calls);
  if(cleanup!==(fault?-4:0))issues.push(fault?'Library hid the close error':'Library reported a false error');
  if(rc!==fault)issues.push(fault?'Caller returned success':'Clean run failed');
  if(lock)issues.push('Mutex still locked');
  if(cached)issues.push('Stale descriptor retained');
  return {fault,calls,cleanup,exit,cached,lock,next,raw,issues,pass:!issues.length};
}

export function planHeader(model,files,token){
  return JSON.stringify(['hub.checkout.qnx/1',model.basis,files,token,model.target,model.kernel,model.compiler,2]);
}
export function observer(token,id){
  const lines=['echo "HUB-START '+token+' '+id+'"','echo "$(uname -s) $(uname -r) $(uname -p)"',
    'echo "KERNEL $(uname -v)"','/system/bin/hub-case-env || exit 7',
    'take() {','  line=$("/system/bin/hub-case$1" "$2" 2>&1 >/dev/null)','  rc=$?',
    '  echo "$1 $2 $line $rc"','  if [ "$rc" -gt 1 ]; then exit 3; fi','}'];
  for(let i=0;i<9;i++)for(const fault of [0,1])lines.push('take '+i+' '+fault);
  return lines.join('\n')+'\necho "HUB-END '+token+'"\n';
}
export async function validateBuild(build,script,hash){
  const names=['-bus','-env',0,1,2,3,4,5,6,7,8].map(n=>'src/bin/hub-case'+n);
  names.push('src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk');
  const pending=new Set(names), result={};
  requireCheck(typeof build==='string' && build.length<=1800,'Invalid build list.');
  for(const row of build.trimEnd().split('\n')){
    const m=/^([a-f0-9]{64})  ([\w/.-]+)$/.exec(row);
    requireCheck(m && pending.delete(m[2]),'Unknown or repeated build entry.');
    result[m[2]]=m[1];
  }
  requireCheck(!pending.size && result['src/observe.sh']===await hash(script),'Incomplete build or changed observer.');
  requireCheck(result['src/bin/hub-case0']!==result['src/bin/hub-case1'],'The two control executables are identical.');
}
async function guestRows(data,model,hash){
  const {token,serial,files,build}=data;
  requireCheck(typeof token==='string' && /^[a-f0-9]{32}$/.test(token) && typeof serial==='string' && serial.length<4500,'Invalid guest data.');
  const id=await hash(planHeader(model,files,token));
  await validateBuild(build,observer(token,id),hash);
  const lines=serial.split('\n');
  requireCheck(same(lines.splice(0,5),['HUB-START '+token+' '+id,model.target,'KERNEL '+model.kernel,
    'COMPILER '+model.compiler,'GUEST cpus=2 parent=10']) && lines.pop()==='HUB-END '+token &&
    lines.length===18,'Unexpected QNX target, build, plan or row count.');
  const raw=lines.map((line,n)=>{
    const prefix=Math.floor(n/2)+' '+(n%2)+' ';
    requireCheck(line.startsWith(prefix),'Wrong row order at QNX observation '+(n+1));
    return line.slice(prefix.length);
  });
  requireCheck(same(raw.slice(0,4),model.controls),'The failing and repaired LCD controls must both reproduce.');
  return raw.slice(4);
}
export async function inspectCheckout(packet,model,hash){
  requireCheck(exact(packet,'data digest')&&hashOK(packet.digest)&&packet.data &&
    packet.digest===await hash(JSON.stringify(packet.data)),'The checkout record checksum differs.');
  const d=packet.data,guest=d.kind==='qnx';
  requireCheck(exact(d,'schema kind basis files '+(guest?'token serial build':'platform rows')) &&
    d.schema==='hub.checkout/1'&&d.basis===model.basis && Array.isArray(d.files) &&
    d.files.length===model.paths.length && d.files.every(hashOK),'Different suite or invalid file hashes.');
  if(!guest)requireCheck(d.kind==='host'&&typeof d.platform==='string'&&/^(darwin|linux) (arm64|x64|arm|riscv64)$/.test(d.platform),'Unexpected host platform.');
  const rows=guest?await guestRows(d,model,hash):d.rows;
  requireCheck(Array.isArray(rows)&&rows.length===14,'Expected seven complete pairs.');
  const apps=model.apps.map((app,i)=>{
    const parts=app.deps.map(j=>d.files[j]);
    const ref=model.reference.find(r=>r.id===app.id&&same(r.inputs,parts));
    const results=[0,1].map(f=>inspectRow(rows[2*i+f],app,f));
    const agreement=ref?same(ref.rows,results.map(r=>r.raw)):null;
    return {name:app.name,id:app.id,parts,results,ref,agreement,
      pass:results.every(r=>r.pass)&&agreement!==false};
  });
  return {guest,source:await hash(JSON.stringify(model.paths.map((path,i)=>[path,d.files[i]]))),
    label:guest?model.target:d.platform,files:d.files,apps,passed:apps.filter(a=>a.pass).length,
    known:apps.filter(a=>a.ref).length,disagreements:apps.filter(a=>a.agreement===false).length};
}
export function changes(a,b){
  requireCheck(a.guest===b.guest&&a.label===b.label,'Use two records from the same platform.');
  return b.apps.map((row,i)=>{
    const prior=a.apps[i];
    return {name:row.name,changed:!same(row.parts,prior.parts),before:prior,after:row,
      verdict:prior.pass?(row.pass?'Passing':'Regressed'):(row.pass?'Fixed':'Failing')};
  });
}
