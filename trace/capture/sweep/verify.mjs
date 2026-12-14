import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {C_SOURCE,pulseLab,pulseReport,testLab,enumerateFive,explore} from './hub-priority.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const requireThat=(x,msg)=>{if(!x)throw Error(msg)};
const model=pulseLab(), parser=pulseReport(model);
const {matrix}=testLab(model,parser,enumerateFive,explore);
export function checkSerial(serial,run,program,host){
  requireThat(/^[a-f0-9]{32}$/.test(run)&&/^[a-f0-9]{64}$/.test(program),'Missing run or build identity.');
  requireThat(serial.length<=1048576,'Serial log too large.');
  const rows=serial.replace(/\r+\n/g,'\n').split('\n');
  const prefix='PRIORITY-'+run+'-';
  const markers=['HUB-SERIAL-ONLY-v1','HUB-PROGRAM-'+program,prefix+'BEGIN',prefix+'QUICK-END',prefix+'END'];
  const pos=markers.map(m=>rows.indexOf(m));
  requireThat(!serial.includes(prefix+'FAILED')&&!serial.includes('Replay aborted:')&&!serial.includes('differs from'),'Guest failed.');
  for(let i=0;i<markers.length;i++)requireThat(pos[i]>=0&&pos[i]===rows.lastIndexOf(markers[i])&&(!i||pos[i]>pos[i-1]),'Missing, repeated or out-of-order marker '+markers[i]);
  const [, ,begin,sep,end]=pos;
  const os=rows.slice(begin+1,begin+4).join(' ');
  requireThat(os==='QNX 8.0.0 x86_64','Wrong guest OS, version or architecture.');
  const quick=rows.slice(begin+4,sep).join('\n')+'\n', full=rows.slice(sep+1,end).join('\n')+'\n';
  const a=parser.verify(quick,matrix),b=parser.verify(full,matrix),c=parser.verify(host,matrix);
  requireThat(a.reported===os&&a.mode==='QUICK'&&b.reported===os&&b.mode==='ALL'&&c.reported==='HOST'&&c.mode==='ALL','Invalid target or sweep mode.');
  requireThat(full.slice(full.indexOf('\n'))===host.slice(host.indexOf('\n')),'Different host and target records.');
  const totals={};
  for(const line of full.split('\n').filter(s=>s.startsWith('P '))){
    const [, ,policy,count,required,extra,miss]=line.split(' ');
    const t=totals[policy]??={cases:0,required:0,falseAlerts:0,missed:0};
    t.cases+=+count;t.required+=+required;t.falseAlerts+=+extra;t.missed+=+miss;
  }
  for(const [rule,n] of [['cycle',2584],['receive',1908],['check',0]]){
    const t=totals[rule];requireThat(t.cases===640512&&t.required===449432&&t.missed===0&&t.falseAlerts===n,'Unexpected aggregate for '+rule);
  }
  return {quick,full,totals};
}
export function verifyDirectory(folder){
  const read=f=>{const p=join(folder,f);const stat=statSync(p);requireThat(stat.isFile()&&stat.size<=1048576,'Invalid evidence file '+f);return readFileSync(p,'utf8')};
  const name=read('run-id').trim(),program=read('program.sha256'),image=read('image.sha256'),host=read('host.txt'),serial=read('serial.log');
  const source=read('src/hub-pulse.c'),cpus=read('vcpus').trim();
  requireThat(['1','2'].includes(cpus),'Invalid vCPU count.');
  requireThat(source===C_SOURCE&&sha(source)==='d1bb121551892033f1fd0573e91feec107125613d748f6d59102ab74dd2f2987','Wrong C source.');
  requireThat(sha(host)==='cf7fb31dfe8f1f94b4c6fd82fe9f8e8e8784f0a196cb1915335071eb46b37cea','Host reference changed.');
  const manifest=(raw,files)=>{
    const a=raw.trimEnd().split('\n');requireThat(a.length===files.length,'Wrong manifest size.');
    return a.map((l,i)=>{const m=l.match(/^([0-9a-f]{64})  (.*)$/);requireThat(m&&m[2]===files[i],'Bad manifest record.');return m[1]});
  };
  const inputs=['src/hub-pulse.c','src/build.sh','src/post_start.custom'];
  const prog=manifest(program,[...inputs,'bin/priority']);
  inputs.forEach((f,i)=>requireThat(sha(read(f))===prog[i],'Build input changed '+f));
  const script=read(inputs[2]);
  requireThat(script.includes('/system/bin/hub-priority --all || exit 1')&&script.includes('PRIORITY-'+name+'-BEGIN'),'Wrong boot script.');
  const disk=manifest(image,['program.sha256','output/ifs.bin','output/disk-qemu.vmdk']);
  requireThat(disk[0]===sha(program),'Image and program manifests differ.');
  const {quick,full,totals}=checkSerial(serial,name,sha(program),host);
  const receipt={schema:'hub/priority-proof/1',environment:'QEMU TCG · QNX 8.0.0 x86_64',physicalBoard:false,vcpus:+cpus,run:name,
    started:read('started-utc').trim(),finished:read('finished-utc').trim(),focusedChecks:60,profileSummaries:96,totals,
    sha256:{source:sha(source),host:sha(host),programManifest:sha(program),binary:prog[3],kernel:disk[1],disk:disk[2],serial:sha(serial),quick:sha(quick),full:sha(full)},
    scope:'Scripted single-thread pulse order and alert decisions. No device I/O, timing guarantee or hardware attestation. Image and binary digests are build records.'};
  return {quick,full,receipt};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const folder=resolve(process.argv[2]||'.');
    const {quick,full,receipt}=verifyDirectory(folder);
    const outputs={'quick.txt':quick,'qnx-all.txt':full,'receipt.json':JSON.stringify(receipt,null,2)+'\n'};
    for(const [file,body] of Object.entries(outputs)){
      const path=join(folder,file);
      if(process.argv[3]==='--save')writeFileSync(path,body,{flag:'wx',mode:0o600});
      else requireThat(readFileSync(path,'utf8')===body,'Saved result differs for '+file);
    }
    console.log('PASS  QNX 8.0.0 x86_64 in QEMU, '+receipt.vcpus+' vCPU. All 60 decisions and 96 summaries match.');
    console.table(receipt.totals);
  }catch(e){console.error('Not verified. '+e.message);process.exitCode=1}
}
