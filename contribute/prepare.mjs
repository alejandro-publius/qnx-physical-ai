import {readFileSync,writeFileSync,mkdtempSync,rmSync,mkdirSync,statSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {read,sha,client,commit} from '../lcd/source.mjs';
import {kernel,compiler,plan} from '../lcd/guest.mjs';
import {lcdStream} from '../lcd/stream.mjs';
import {insist,jobFor,planText,scriptFor,roles,notice} from './protocol.mjs';
export const own=n=>readFileSync(new URL(n,import.meta.url),'utf8');
export function trustedText(path){
  const stat=statSync(path);
  insist(stat.isFile()&&stat.size>0&&stat.size<=131072,'Select a nonempty C source or patch of at most 128 KiB.');
  const data=readFileSync(path),s=data.toString('utf8');
  insist(Buffer.from(s).equals(data)&&!s.includes('\0'),'Expected UTF-8 text.');
  return s;
}
// Apply just one reviewed LCD patch to a private scratch copy. The library is fixed.
export function candidate(path){
  let data=trustedText(path);
  if(path.endsWith('.c'))return data;
  insist(/\.(diff|patch)$/.test(path),'Use a .c, .diff or .patch file.');
  if(data.startsWith(notice))data=data.slice(notice.length);
  const pair=read('sources/pair.patch');
  if(data.startsWith(pair))data=data.slice(pair.length);
  const lines=data.split('\n'),header='diff --git a/'+client+' b/'+client;
  insist(lines.filter(l=>l.startsWith('diff --git ')).length===1&&lines[0]===header &&
    lines.filter(l=>l.startsWith('--- ')).join()==='--- a/'+client &&
    lines.filter(l=>l.startsWith('+++ ')).join()==='+++ b/'+client &&
    !/^(rename |copy |old mode |new mode |deleted file |new file |GIT binary patch)/m.test(data),
    'Supply one git diff changing only '+client+'.');
  const dir=mkdtempSync(join(tmpdir(),'hub-apply-'));
  try{
    const dest=join(dir,client);
    mkdirSync(dirname(dest),{recursive:true});
    writeFileSync(dest,read('sources/lcd-1602.c'));
    execFileSync('git',['apply','--whitespace=error','-'],{cwd:dir,timeout:5000,input:data,
      env:{PATH:process.env.PATH,LC_ALL:'C',GIT_CEILING_DIRECTORIES:dirname(dir)}});
    return trustedText(dest);
  }finally{rmSync(dir,{recursive:true,force:true})}
}
function manifest(files){
  return Object.keys(files).sort().map(n=>sha(files[n])+'  src/'+n+'\n').join('');
}
let shared;
export function fixture(){
  if(shared)return shared;
  const f=plan('f'.repeat(32),2).files;
  delete f['observe.sh'];
  f['stock/program.c']=read('sources/lcd-1602.c');
  f['candidate/program.c']=own('probe.c');
  const bytes=lcdStream().writes;
  f['candidate/expected.inc']=bytes.reduce((s,b,i)=>s+b+','+((i+1)%32?'':'\n'),'')+'\n';
  const cmd=f['build.sh'].split('\n').find(l=>l.endsWith('/hub-case-stop'));
  insist(cmd&&cmd.includes('-Istop '),'Expected a reference compile command.');
  for(const name of ['stock','candidate'])f['build.sh']+=cmd.replaceAll('stop',name)+'\n';
  const basis=sha(JSON.stringify([commit,kernel,compiler,manifest(f),sha(own('protocol.mjs'))]));
  shared={basis,files:f,kernel,compiler};
  return shared;
}
export function newJob(program,at=194,cpu=2,id=randomBytes(16).toString('hex')){
  return jobFor(fixture().basis,sha(program),at,cpu,id);
}
export function assemble(program,job){
  insist(JSON.stringify(newJob(program,job.at,job.cpu,job.id))===JSON.stringify(job),'Request does not match this source or fixture.');
  const files={...fixture().files,'candidate/submitted.c':program,'observe.sh':scriptFor(job,sha(planText(job)))};
  return {files,manifest:manifest(files),job};
}
function put(root,name,data){
  const path=join(root,name);
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  writeFileSync(path,data,{flag:'wx',mode:0o600});
}
export function stage(root,program,job){
  const p=assemble(program,job);
  mkdirSync(root,{mode:0o700});
  for(const [file,body] of Object.entries(p.files))put(root,'src/'+file,body);
  put(root,'cpus',job.cpu+'\n');put(root,'boot-id',job.id+'\n');
  put(root,'request.json',JSON.stringify(job)+'\n');put(root,'inputs.sha256',p.manifest);
}
export function seal(root){
  const get=n=>readFileSync(join(root,n),'utf8');
  const job=JSON.parse(get('request.json'));
  const p=assemble(get('src/candidate/submitted.c'),job);
  insist(get('boot-id')===job.id+'\n'&&get('cpus')===job.cpu+'\n'&&get('inputs.sha256')===p.manifest,'Stage mismatch.');
  for(const [n,body] of Object.entries(p.files))insist(get('src/'+n)===body,'Changed input '+n);
  const names=new Set(['bus','env',...roles].map(r=>'src/bin/hub-case-'+r).concat(['src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk']));
  for(const row of get('build.sha256').trimEnd().split('\n')){
    const m=/^([a-f0-9]{64})  (\S+)$/.exec(row);
    insist(m&&names.delete(m[2]),'Unexpected artifact.');
    if(m[2]==='src/observe.sh')insist(sha(p.files['observe.sh'])===m[1],'Wrong observer.');
  }
  insist(!names.size,'Incomplete build manifest.');
  return job;
}
export function boot(root){
  // The existing private guest runner expects a sibling guest.mjs for its seal step.
  const parent=dirname(resolve(root));
  for(const n of ['mac-guest.sh','linux-guest.sh'])put(parent,n,read(n));
  put(parent,'guest.mjs','import {seal} from '+JSON.stringify(import.meta.url)+';\nif(process.argv[2]!=="seal")throw Error("Expected seal");seal(process.argv[3]);\n');
  insist(['darwin','linux'].includes(process.platform),'Use the documented Mac or Linux environment.');
  const name=process.platform==='darwin'?'mac-guest.sh':'linux-guest.sh';
  execFileSync('bash',[name,'guest'],{cwd:parent,stdio:'inherit',timeout:610000});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [file,out,at='194',cpus='2']=process.argv.slice(2);
  const s=candidate(file),job=newJob(s,Number(at),Number(cpus));
  mkdirSync(out,{mode:0o700});
  const dir=join(out,'guest');
  stage(dir,s,job);boot(dir);seal(dir);
}
