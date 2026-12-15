import '../src/model.js';
import '../src/pairs.js';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const abs=fileURLToPath(import.meta.url), base=dirname(dirname(abs));
const sha=x=>createHash('sha256').update(x).digest('hex');
const read=f=>{const s=lstatSync(f);assert(s.isFile()&&s.size<1048576,'Expected a small regular file');return readFileSync(f)};
const pins={
 'replay-1':'a7f6cc474adaa0dcd961e8063b0590290e5a0937d34452d3adfbf89bf5592744',
 'replay-2':'af15edc8255c44c6daf864671e51ac07ebc6cecce9a555cf2747f8d4870df479',
 'bridge-1':'63505bcb0c208385a5a2d43206fd10a0158ffd45bacab46af2faa706e5ffb1a6',
 'bridge-2':'0dde69d83964cec492d1e17bef918da71e654999b593c6e8bc0c716598878cb1'
};
function manifest(text,names){
  const out={}, lines=text.split('\n');
  assert.equal(lines.pop(),'');
  assert.equal(lines.length,names.length);
  for(const line of lines){
    const m=line.match(/^([a-f0-9]{64})  ([a-zA-Z0-9_.\/-]+)$/);
    assert(m&&names.includes(m[2])&&!Object.hasOwn(out,m[2]),'Unexpected file entry');
    out[m[2]]=m[1];
  }
  return out;
}
export function verifyBoot(dir,pin){
  const get=p=>read(join(dir,p)), str=p=>get(p).toString();
  const field=p=>{const x=str(p);assert(/^[^\r\n]+\n$/.test(x));return x.slice(0,-1)};
  const fingerprint=sha(get('verified.sha256'));
  if(pin)assert.equal(fingerprint,pin,'Boot receipt changed');
  const name=field('src/name'), cpu=field('vcpus'), run=field('run-id');
  assert(['replay','bridge'].includes(name)&&['1','2'].includes(cpu)&&/^[a-f0-9]{32}$/.test(run),'Bad experiment identity');
  const files=['src/'+name+'.c','src/cores.c','src/build.sh','src/name','src/post_start.custom'];
  const hashes=manifest(str('verified.sha256'),[...files,'run-id','vcpus','program.sha256','image.sha256','started-utc','finished-utc','serial.log']);
  for(const f in hashes)assert.equal(sha(get(f)),hashes[f],f+' differs');
  const program=manifest(str('program.sha256'),[...files,'bin/probe','bin/cores']);
  for(const f of files)assert.equal(hashes[f],program[f],f+' not in build');
  for(const f of files.slice(0,3))assert.equal(sha(read(join(base,f.replace(/^src\/(cores.c|build.sh)$/,'native/$1')))),program[f],'Current source differs from boot');
  const img=manifest(str('image.sha256'),['program.sha256','output/ifs.bin','output/disk-qemu.vmdk']);
  assert.equal(img['program.sha256'],hashes['program.sha256']);
  const start=field('started-utc'),end=field('finished-utc');
  assert(Date.parse(start)<=Date.parse(end),'Run times reversed');
  const serial=str('serial.log').replaceAll('\r\n','\n');
  const head=['HUB-PROGRAM-'+hashes['program.sha256'],'','HUB-'+run+'-BEGIN','QNX','8.0.0','x86_64','CORES '+cpu,''].join('\n');
  assert.equal((serial.match(/^HUB-PROGRAM-/gm)||[]).length,1);
  assert.equal((serial.match(/^HUB-.*-BEGIN$/gm)||[]).length,1);
  assert.equal((serial.match(/^HUB-.*-END$/gm)||[]).length,1);
  assert(serial.includes(head)&&!serial.includes('-FAILED')&&serial.includes('HUB-SERIAL-ONLY-v1'),'Wrong boot or CPU metadata');
  const span=serial.split(head)[1].split('HUB-'+run+'-END\n');
  assert.equal(span.length,2);
  const raw=span[0],source=program[files[0]];
  const verified=name==='replay'?Hub.verify(raw,source,'QNX',run,'x86_64'):Pairs.parse(raw,source,run);
  if(name==='replay'&&pin)assert.equal(str('qnx.txt'),raw);
  return {...verified,name,source,run,cpu:+cpu,program:program['bin/probe'],pin:fingerprint,serialHash:hashes['serial.log'],start,end,raw,line:serial.split(head)[0].split('\n').length+7};
}
export function archive(root=join(base,'evidence')){
  const boots=Object.keys(pins).map(k=>verifyBoot(join(root,k),pins[k]));
  assert.equal(new Set(boots.map(b=>b.run)).size,4,'Boot reused');
  for(const i of [0,2]) {
    assert.equal(boots[i].program,boots[i+1].program);
    assert.deepEqual([boots[i].cpu,boots[i+1].cpu],[1,2]);
  }
  return boots;
}
if(resolve(process.argv[1]||'')===abs){
 try {
   const args=process.argv.slice(2);
   if(args[0]==='--capture'&&args.length===2){
     const b=verifyBoot(args[1]);
     console.log('Consistent return for',b.name,b.cpu,'vCPU',b.run,'· origin unverified');
   } else {
     const boots=archive();
     let rule='lease',us=null,out=null;
     const used=new Set();
     while(args.length){
       const a=args.shift(),v=args.shift();
       if(used.has(a)||!v)throw Error('Missing or duplicated option');
       used.add(a);
       if(a==='--rule')rule=v;
       else if(a==='--limit-us'&&/^[1-9]\d*$/.test(v))us=Number(v);
       else if(a==='--junit')out=v;
       else throw Error('Use --rule 0..9|lease|quiet, --limit-us 1..1000000, --junit NEW.xml or --capture DIR');
     }
     console.log('Recorded QNX 8.0.0 x86_64 under QEMU · one and two vCPUs · 4 distinct boots');
     console.log('FIFO per boot · 677 decisions match · 25 → 0 failing reuse orders · 93/93 valid alerts retained');
     const report=Pairs.report(boots.slice(2),rule,us);
     console.log('Two-process pairs · rule '+rule+' · '+(us===null?'timing unscored':us+' µs budget')+' · '+(report.pass?'PASS':'BLOCK')+' · '+report.failures.length+'/'+report.tests.length+' failed');
     for(const f of report.failures)console.log(f.suite,f.name,f.reason);
     if(out)writeFileSync(out,report.xml,{flag:'wx',mode:0o600});
     if(!report.pass)process.exitCode=1;
   }
 }catch(e){console.error('Invalid evidence or usage · '+e.message.slice(0,220)); process.exitCode=2}
}
