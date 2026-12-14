import {check,source as transportSource,probe} from '../capture/common.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=n=>readFileSync(root+n,'utf8');
const write=(n,s)=>writeFileSync(root+n,s);
const sha=x=>createHash('sha256').update(x).digest('hex');
const cli=read('lab/hub-priority.mjs');
const cut=(start,end)=>{const a=cli.indexOf(start),b=cli.indexOf(end,a);if(a<0||b<=a)throw Error('Engine boundaries changed');return cli.slice(a,b)};
const core=cut('function pulseLab()', 'function enumerateFive(')+cut('function pulseReport(engine)','function testLab(');
const kit=cut('// QNX Hub','function runCLI(')+cut('function readSmall','try { runCLI(')+read('lab/trace.js')+'\n'+read('lab/runner.mjs');
write('pulse-kit.mjs',kit);
const c=execFileSync(process.execPath,[root+'pulse-kit.mjs','--emit'],{encoding:'utf8'});
write('lab/priority.c',c);
const {matrix,report,engine}=Function(cut('function pulseLab()', 'function runCLI(')+
  '\nconst engine=pulseLab(),report=pulseReport(engine);return {engine,report,matrix:testLab(engine,report,enumerateFive,explore).matrix}')();
const example=Function(read('lab/trace.js')+'\nreturn exampleTrace')()(engine,report);
write('evidence/sensor-example.txt',example);
const host=read('evidence/linux-all.txt');
if(report.verify(host,matrix).mode!=='ALL')throw Error('Expected full run.');
const station=JSON.parse(read('examples/station/captures.json'));
for(const r of station.records){
  for(const f of ['transport.h','platform.c'])if(sha(read('examples/station/'+f))!==r.source[f])throw Error('Station source changed.');
}
const {recordings}=await import('./evidence.mjs');
const {guests,traces}=await recordings(matrix);
const linux=JSON.parse(read('evidence/linux-queue.json'));
const transport=traces[0], repeat=traces[1];
const summaries=text=>text.split('\n').filter(row=>row.startsWith('P ')).join('\n');
if(summaries(read('evidence/posix-sweep.txt'))!==summaries(host))throw Error('Linux sweep differs.');
const data={guests,repeat,linux,linuxSweep:read("evidence/posix-sweep.txt"),transportSource,probe,transport,matrix,host,sha:sha(c),kit,kitSha:sha(kit),c,example,station,fifo:read('examples/fifo/QNX-Hub-Replay.html')};
const js=core+'\n'+read('lab/trace.js')+'\nconst data='+JSON.stringify(data).replaceAll('<','\\u003c')+';\n'+read('capture/verify.js')+'\n'+read('app/transport.js')+'\n'+read('app/main.js');
const output=read('app/shell.html').replace('/*STYLES*/',()=>read('app/style.css')+'\n'+read('app/transport.css')).replace('/*APP*/',()=>js);
write('index.html',output);
write('QNX-Hub-Trace.html',output.replace("const incoming=location.hash.slice(1);","const incoming=location.hash.slice(1)||'transport';"));
console.log('Built index.html, pulse-kit.mjs and lab/priority.c | '+sha(output).slice(0,16));
