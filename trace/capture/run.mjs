import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {root,sha,source,probe,check,read} from './common.mjs';

const [cmd,...args]=process.argv.slice(2);
const execute=(bin,a,opt={})=>execFileSync(bin,a,{timeout:60000,maxBuffer:64*1024*1024,stdio:['pipe','pipe','inherit'],...opt});
const save=(path,bytes)=>writeFileSync(path,bytes,{flag:'wx',mode:0o600});
const safe=(file,size)=>{const st=statSync(file);if(!st.isFile()||st.size>size)throw Error('Invalid file size: '+file);return readFileSync(file)};
const requireOk=(yes,s)=>{if(!yes)throw Error(s)};
function show(result){
  const {header:h,rows}=result;
  console.log(h.os,h.release,h.cpu,h.nonce);
  console.log('240 application events, 60 sends, 60 receives, 60 verified decisions.');
  for(const r of rows.filter(t=>t.sample===1&&[13,14,15,19].includes(t.step)))
    console.log(r.name.padEnd(9),r.step,r.op,'R'+r.id,'tag',r.tag,'active',r.active,r.op==='K'?'expected '+r.expected+' observed '+r.observed:'');
  console.log(h.os==='QNX'?'120 COMM rows bracketed by user markers.':'Linux POSIX message queues. No QNX or kernel trace.');
}
const flags=['-std=c11','-O2','-Wall','-Wextra'];
async function capture(mode,dir,alias,arch){
  const native=mode==='qnx';
  if(native){
    requireOk(/^[a-zA-Z0-9][\w.-]{0,99}$/.test(alias)&&['x86_64','aarch64'].includes(arch),'Supply a configured SSH alias and a target CPU.');
    execute('sh',['-c','command -v qcc && command -v traceprinter && command -v ssh']);
  } else requireOk(process.platform==='linux','The host experiment needs Linux POSIX message queues.');
  mkdirSync(dir,{mode:0o700});
  const path=f=>join(dir,f),put=(f,b)=>save(path(f),b);
  const id=randomBytes(16).toString('hex');
  put('transport.c',probe);
  const elf=path('probe.elf');
  const variant=arch==='x86_64'?'gcc_ntox86_64':'gcc_ntoaarch64le';
  execute(native?'qcc':(process.env.CC||'cc'),[
    ...(native?['-V'+variant,'-DHUB_REQUIRE_QNX']:['-pedantic','-Werror']),
    ...flags,path('transport.c'),'-o',elf,...(native?[]:['-lrt'])]);
  const binary=safe(elf,8*1024*1024);
  requireOk(binary.toString('hex',0,6)==='7f454c460201'&&binary.readUInt16LE(18)===(arch==='x86_64'?62:183),'Unexpected ELF platform.');
  let raw,kev=null,decoded=null,events='';
  if(native){
    const remote='/tmp/hub-'+id;
    const ssh=(s,input)=>execute('ssh',['-T','-o','BatchMode=yes','-o','ConnectTimeout=10','-o','StrictHostKeyChecking=yes',alias,s],{input});
    // The dispatcher never stops another logger. Run only on an isolated test guest.
    const prep='set -eu; umask 077; test "$(uname -s)" = QNX; case "$(uname -r)" in 8.0*) ;; *) exit 2;; esac; '+
      'command -v tracelogger >/dev/null; mkdir '+remote;
    ssh(prep);
    const enter='set -eu; umask 077; cd '+remote+'; ';
    try{
      ssh(enter+'cat > probe; chmod 700 probe',binary);
      const script=enter+'tracelogger -s 4 -F1 -F2 -F3 -F4 -F7 -f run.kev > logger.log 2>&1 & logger=$!; '+
        'sleep 1; kill -0 "$logger"; code=0; ./probe '+id+' > run.txt || code=$?; '+
        'wait "$logger" || { cat logger.log >&2; exit 2; }; test "$code" -eq 0; cat run.txt';
      raw=ssh(script).toString('utf8');
      put('run.txt',raw);
      const bytes=ssh(enter+'cat run.kev');
      requireOk(bytes.length>0,'No trace bytes.');
      put('private.kev',bytes);kev=sha(bytes);
    }finally{
      ssh(enter+'rm -f probe run.kev logger.log run.txt; cd /tmp; rmdir '+remote);
    }
    const printed=execute('traceprinter',['-f',path('private.kev')]);
    put('private.trace',printed);decoded=sha(printed);
    events=HubTransport.extract(printed.toString('utf8'),HubTransport.header(raw));
  }else{
    raw=execute(elf,[id]).toString('utf8');put('run.txt',raw);
  }
  const pack={schema:'hub-transport/1',id,backend:native?'QNX':'LINUX',arch,
    source,binary:sha(binary),stdout:sha(raw),kev,decoded,filtered:sha(events),
    finished:new Date().toISOString(),exit:0,raw,events};
  const checked=await check(pack);
  put('replay.json',JSON.stringify(pack,null,2)+'\n');
  // Replace only the first recording. Preserve the other reference captures.
  const html=read('QNX-Hub-Trace.html');
  const encode=obj=>JSON.stringify(obj).replaceAll('<','\\u003c');
  const sample=encode(JSON.parse(read('evidence/qnx-trace-1.json')));
  requireOk(html.split(sample).length===2&&html.includes(source),'Rebuild with node scripts/build.mjs. The verified JSON was saved.');
  put('replay.html',html.replace(sample,()=>encode(pack)).replace('const primaryCaptureLabel="QNX · Boot A"','const primaryCaptureLabel="Local recording"'));
  show(checked);console.log('Open the verified run:',path('replay.html'));
}
async function verify(path){
  const full=statSync(path).isDirectory();
  const pack=JSON.parse(safe(full?join(path,'replay.json'):path,210000));
  const result=await check(pack);
  if(full){
    for(const [name,key] of [['transport.c','source'],['probe.elf','binary'],['run.txt','stdout'],
        ...(pack.backend==='QNX'?[['private.kev','kev'],['private.trace','decoded']]:[])]){
      const b=safe(join(path,name),64*1024*1024);
      requireOk(sha(b)===pack[key],name+' hash differs.');
      if(key==='decoded')requireOk(HubTransport.extract(b.toString('utf8'),result.header)===pack.events,'Filtered records differ.');
    }
    console.log('Local files match their recorded hashes.');
  }
  show(result);
  console.log('Consistency check only. A saved file cannot establish execution origin.');
}
function sweep(dir){
  requireOk(process.platform==='linux','Linux required');
  mkdirSync(dir,{mode:0o700});
  const file=join(dir,'sweep');
  execute(process.env.CC||'cc',[...flags,'-pedantic','-Werror',root+'capture/sweep.c','-o',file,'-lrt']);
  const id=randomBytes(16).toString('hex');
  const text=execute(file,[id],{timeout:300000}).toString('utf8');
  const summary=x=>x.split('\n').filter(l=>l.startsWith('P '));
  const expected=summary(read('evidence/linux-all.txt'));
  requireOk(expected.length===96&&JSON.stringify(summary(text))===JSON.stringify(expected)&&text.endsWith('END\n'),'Sweep mismatch');
  save(join(dir,'sweep.txt'),text);
  console.log('96 summaries match, including all ordered decision checksums. Linux POSIX queues only.');
}
try{
  if(cmd==='linux'&&args.length===1)await capture(cmd,args[0],null,process.arch==='x64'?'x86_64':'aarch64');
  else if(cmd==='qnx'&&args.length===4&&args[3]==='--isolated-guest')await capture(cmd,args[2],args[0],args[1]);
  else if(cmd==='verify'&&args.length===1)await verify(args[0]);
  else if(cmd==='sweep'&&args.length===1)sweep(args[0]);
  else throw Error('Expected linux NEW_DIR | sweep NEW_DIR | qnx SSH_ALIAS x86_64|aarch64 NEW_DIR --isolated-guest | verify DIR_OR_REPLAY_JSON');
}catch(e){console.error(e.message);process.exitCode=1}
