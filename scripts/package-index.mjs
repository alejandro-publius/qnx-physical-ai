// Read public QNX APKINDEX metadata. No APK or build script is downloaded or run.
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as http from 'node:http';
const sha=b=>createHash('sha256').update(b).digest('hex');
export const indexes=['8.0.3','8.0.5'].flatMap(release=>['core','extra'].flatMap(group=>
  ['x86_64','aarch64'].map(arch=>({release,group,arch,
    url:'https://repo.oss.qnx.com/'+[release,group,arch,'APKINDEX.tar.gz'].join('/')}))));

// The index is a sequence of concatenated gzip members. Parse tar headers
// in memory. Keep only the APKINDEX data, never extract paths to disk.
export function packageFacts(bytes,arch) {
  const data=gunzipSync(bytes,{maxOutputLength:10*1024*1024});
  let text;
  for(let offset=0;offset+512<=data.length;){
    const part=data.subarray(offset,offset+512);
    if(part.every(b=>b===0)){offset+=512;continue;}
    const name=part.toString('utf8',0,100).split('\0')[0];
    const size=part.toString('ascii',124,136).replace(/[\0 ]+$/,'');
    if(!/^[0-7]{1,11}$/.test(size))throw Error('Invalid tar size.');
    const length=parseInt(size,8);
    offset+=512;
    if(offset+length>data.length)throw Error('Truncated package index.');
    if(name==='APKINDEX'){
      if(text!==undefined)throw Error('Repeated index.');
      text=data.toString('utf8',offset,offset+length);
    }
    offset+=Math.ceil(length/512)*512;
  }
  if(!text?.trim())throw Error('Empty package index.');
  const seen=new Set();
  return text.trim().split(/\n\n+/).map(item=>{
    const fields=new Map(item.split('\n').map(line=>[line[0],line.slice(2)]));
    const [name,version,origin,license]=['P','V','o','L'].map(k=>fields.get(k));
    if(fields.get('A')!==arch || ![name,version,origin].every(s=>s && /^[a-zA-Z0-9_+.-]{1,160}$/.test(s)) ||
       !license || license.length>512 || seen.has(name+' '+version))throw Error('Inconsistent package index.');
    seen.add(name+' '+version);
    const commit=fields.get('c');
    // Missing and -dirty fields cannot identify an exact recipe.
    return [name,version,origin,license,/^[a-f0-9]{40}$/.test(commit)?commit:null];
  });
}

export async function snapshot(load,date) {
  const sources=[],rows=new Map(),commits=[];
  for(const source of indexes) {
    const bytes=await load(source);
    const facts=packageFacts(bytes,source.arch);
    const id=sources.length;
    sources.push({...source,sha256:sha(bytes),count:facts.length});
    for(const [name,version,origin,license,ref] of facts) {
      const key=JSON.stringify([name,version,origin,license]);
      let row=rows.get(key);
      if(!row){row=[name,version,origin,license,[]];rows.set(key,row);}
      if(ref && !commits.includes(ref))commits.push(ref);
      row[4].push([id,ref?commits.indexOf(ref):-1]);
    }
  }
  return {date,sources,commits,rows:[...rows.values()]};
}

async function pull({url}){
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error(url+' returned '+r.status);
  const parts=[];
  let total=0;
  for await(const b of r.body) {
    total+=b.byteLength;
    if(total>4*1024*1024)throw Error('Unexpected package index size.');
    parts.push(b);
  }
  return Buffer.concat(parts);
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [mode,arg,date,...rest]=process.argv.slice(2);
  const path=new URL('../web/package-index.json',import.meta.url);
  if(rest.length || !['--check','--write'].includes(mode) ||
    (mode==='--write' && !/^\d{4}-\d\d-\d\d$/.test(date)) || !arg)
    throw Error('Use --check DIRECTORY|--fetch or --write DIRECTORY|--fetch YYYY-MM-DD');
  const online=arg==='--fetch';
  if(online && process.env.HTTPS_PROXY)http.setGlobalProxyFromEnv?.();
  const current=mode==='--check'?JSON.parse(readFileSync(path,'utf8')):null;
  const data=await snapshot(online?pull:src=>readFileSync(join(arg,[src.release,src.group,src.arch].join('-')+'.tgz')),
    current?.date??date);
  if(current){
    if(JSON.stringify(current)!==JSON.stringify(data))throw Error('QNX package metadata differs from the snapshot.');
  } else {
    // Line-oriented for reviewable changes in a pull request.
    const {rows,...header}=data;
    writeFileSync(path,JSON.stringify(header).slice(0,-1)+',"rows":[\n'+rows.map(row=>JSON.stringify(row)).join(',\n')+'\n]}\n');
  }
  console.log(new Set(data.rows.map(x=>x[0])).size,'packages in',data.sources.length,'QNX indexes');
}
