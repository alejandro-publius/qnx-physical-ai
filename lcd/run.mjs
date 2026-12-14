import {existsSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {read,sha,source,patch,commit,demand} from './source.mjs';
import {compiled,fullSweep} from './compile.mjs';
import {lcdJob,gateCases,inspectGate} from './check.mjs';
export function contract(){
  return sha(JSON.stringify([commit,...['host.c','stream.mjs','source.mjs','compile.mjs','check.mjs','run.mjs','sources/rpi_i2c.h']
    .map(f=>sha(read(f))),sha(patch('stop'))]));
}
export function runGate(job,program){
  const rows=compiled(program,false,execute=>gateCases(job.at).map(pair=>execute(pair.map(String))));
  return {schema:'hub.lcd.host-result/1',job,source:sha(program),rows};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try {
    const args=process.argv.slice(2);
    const flag=name=>{
      const i=args.indexOf(name);
      if(i===-1)return null;
      demand(args[i+1]&&!args[i+1].startsWith('--'),'Missing argument to '+name);
      return args.splice(i,2)[1];
    };
    if(args.length===1&&args[0]==='--sweep'){
      const data=fullSweep();
      for(const name of ['cleanup','deferred','stop'])console.log(name+' · '+data[name].log.trimEnd().split('\n').length+' host observations checked.');
      console.log('All 7,794 write positions plus four controls per application matched the independent stream model.');
    }else{
      const c=contract();
      const file=flag('--client'),at=flag('--at'),outfile=flag('--out'),review=flag('--review');
      demand(!args.length && !(review&&(at||file||outfile)),'Use [--client TRUSTED.c] [--at N] [--out FILE] or --review FILE or --sweep.');
      const requested=existsSync(join(import.meta.dirname,'request.json'));
      let job=requested?JSON.parse(read('request.json')):lcdJob(c,Number(at??44),randomBytes(16).toString('hex'));
      demand(!requested||!at,'An exported case has a fixed position.');
      demand(JSON.stringify(job)===JSON.stringify(lcdJob(c,job.at,job.id)),'Request does not match this test.');
      if(requested)demand(read('change.patch')===patch('stop'),'Downloaded patch differs.');
      let packet;
      if(review){
        demand(statSync(review).size<8192,'Unexpected report size.');
        packet=JSON.parse(readFileSync(review,'utf8'));
      }else{
        const fixed=source('stop').program;
        if(requested)demand(fixed===read('fixed.c'),'Exported client differs from patch.');
        if(file)demand(statSync(file).size<65536,'Use a small, trusted LCD sample source file.');
        const program=file?readFileSync(file,'utf8'):fixed;
        packet=runGate(job,program);
      }
      const result=inspectGate(packet,c,requested?job:null);
      if(!review)writeFileSync(outfile??'return.json',JSON.stringify(packet,null,2)+'\n',{flag:'wx',mode:0o600});
      console.log('Host C · write '+packet.job.at+' · '+result.passed+'/4 checks passed');
      for(const [i,r] of result.rows.entries()){
        const v=r.actual;
        console.log((i+1)+'  '+(r.at?'write failed':'writes OK')+' / '+(r.end?'cleanup failed':'cleanup OK')+
          '    exit '+v.exit+'    later writes '+(r.at?v.calls-r.at:0)+'    cleanups '+v.cleanupCount+(r.why?'    FAIL '+r.why:''));
      }
      if(result.first)process.exitCode=1;
    }
  }catch(e){console.error(e.message);process.exitCode=2}
}
