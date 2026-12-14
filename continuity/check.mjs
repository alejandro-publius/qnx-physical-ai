import {realpathSync} from 'node:fs';
import {readFileSync,statSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {sha,load} from './stage.mjs';
import {checkReport,paths,must} from './review.mjs';
export function pins(){
 const contract=sha(JSON.stringify(['trial.c','queue.h','review.mjs','check.mjs'].map(k=>[k,sha(load(k))])));
 return {contract,original:sha(load('candidate.h'))};
}
export function execute({key=42,only='',candidate=load('candidate.h')}={}){
 must(Number.isInteger(key)&&key>1&&key<=999999&&(!only||paths.includes(only)),'Bad order or sequence');
 const root=mkdtempSync(join(tmpdir(),'hub-check-'));
 try{
  for(const n of ['trial.c','queue.h'])writeFileSync(join(root,n),load(n));
  writeFileSync(join(root,'candidate.h'),candidate);
  const opts={cwd:root,timeout:90000,maxBuffer:160000,encoding:'utf8',env:{PATH:process.env.PATH,LC_ALL:'C',TMPDIR:root}};
  execFileSync('cc',['-D_POSIX_C_SOURCE=200809L','-std=c11','-O2','-Wall','-Wextra','-Werror','trial.c','-o','probe'],opts);
  const raw=execFileSync(join(root,'probe'),[String(key),'forward',...(only?[only]:[])],opts);
  return {schema:'hub-recovery/1',contract:pins().contract,candidate:sha(candidate),platform:process.platform,key,only,raw};
 }finally{rmSync(root,{recursive:true,force:true})}
}
export function xml(report,review){
 const rows=review.rows.filter(r=>r.mode===2);
 const entries=rows.map(r=>'  <testcase classname="hub.recovery" name="'+r.path+'">'+(r.fault?'<failure message="'+r.fault+'">'+r.line+'</failure>':'')+'</testcase>');
 return ['<?xml version="1.0" encoding="UTF-8"?>','<testsuite name="QNX Hub host recovery" tests="'+rows.length+'" failures="'+review.stats[2].bad+'">',
  '  <properties><property name="header" value="'+report.candidate+'"/><property name="platform" value="'+report.platform+'"/></properties>',...entries,'</testsuite>',''].join('\n');
}
function readSmall(file){
 must(statSync(file).isFile()&&statSync(file).size<=128*1024,'Expected a small regular file');return readFileSync(file,'utf8');
}
function main(args){
 const input=args[0]==='--verify';
 let report;
 if(input){
  must(args.length===2,'Use node check.mjs --verify recovery.json');
  report=JSON.parse(readSmall(args[1]));
 }else{
  const options={};
  for(let i=0;i<args.length;i+=2){
   const k=args[i],v=args[i+1];
   must(v&&['--candidate','--case','--id'].includes(k)&&!Object.hasOwn(options,k),'Options are --candidate <trusted.h>, --id <2..999999> and --case <QC>');
   options[k]=v;
  }
  must(!['recovery.json','recovery.xml'].some(file=>existsSync(file)),'Use an empty output directory. Existing returns are preserved.');
  report=execute({key:Number(options['--id']||42),only:options['--case']||'',candidate:options['--candidate']?readSmall(options['--candidate']):undefined});
 }
 const v=checkReport(report,pins());
 if(!input){
  writeFileSync('recovery.json',JSON.stringify(report)+'\n',{flag:'wx'});
  writeFileSync('recovery.xml',xml(report,v),{flag:'wx'});
 }
 console.log('Host · '+report.platform+' · '+(v.custom?'edited code, no native match':'bundled code')+' · '+report.candidate);
 for(const [i,name] of ['ID first','Work first','Candidate'].entries()){
  const x=v.stats[i];console.log(name+' · '+x.bad+'/'+x.count+' failed · '+x.missing+' missing · '+x.duplicates+' duplicate'+(x.first?' · first '+x.first:''));
 }
 if(v.stats[2].bad){
  const row=v.rows.find(r=>r.mode===2&&r.path===v.stats[2].first);
  console.log(row.fault+' · '+row.line);
  console.log('Reproduce from a fresh folder with --case '+row.path+' --id '+report.key+' and the same header.');
  process.exitCode=1;
 }
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=2}
}
