// A local source graph is a set of lexical observations. No build system,
// preprocessor, object code or target is consulted.
import {scan} from './match.mjs';
import {scanSource} from './port-match.mjs';
import {ports} from './port-catalog.mjs';

// Additional QNX calls are useful in a diagram even without a workflow.
// Keep them out of the six probe families used to recommend tests.
const extras=new Map();
for(const [kind,names] of Object.entries({
  channel:['ChannelCreate','ChannelCreateExt','ChannelDestroy','ConnectAttach','ConnectDetach','ConnectServerInfo','name_attach','name_detach','name_open','name_close'],
  service:['resmgr_attach','resmgr_detach','resmgr_msgread','resmgr_msgwrite','dispatch_create','dispatch_block','dispatch_handler','dispatch_destroy','iofunc_func_init','iofunc_attr_init','thread_pool_create','thread_pool_start'],
  device:['devctl','devctlv','ThreadCtl','mmap_device_io','mmap_device_memory','InterruptAttachEvent','InterruptAttachThread','InterruptWait','InterruptDetach'],
}))for(const name of names)extras.set(name,kind);

function relativeTo(file,header) {
  const path=file.split('/').slice(0,-1);
  for(const part of header.split('/')){
    if(part==='..'){if(!path.length)return;path.pop();}
    else if(part && part!=='.')path.push(part);
  }
  return path.join('/');
}

export function sourceGraph(files) {
  const entries=new Map(Object.keys(files).map(name=>[name,{
    calls:[],libraries:[],headers:[],usedBy:[],omitted:0
  }]));
  const suffixes=new Map();
  for(const path of entries.keys()){
    const parts=path.split('/');
    while(parts.length){
      const key=parts.join('/');
      suffixes.set(key,suffixes.has(key)?null:path);
      parts.shift();
    }
  }
  for(const [path,entry] of entries) {
    const text=files[path],edges=new Set(),apis=new Set(),libs=new Set();
    scan(text,hit=>{
      if(apis.has(hit.api))return;
      apis.add(hit.api);
      entry.calls.push(hit);
    },extras);
    scanSource(text.replace(/\r\n?/g,'\n'),(id,line,token)=>{
      if(!id||libs.has(id))return;
      const port=ports.find(p=>p.id===id);
      if(!port)return;
      libs.add(id);
      entry.libraries.push({id,line,token,name:port.name,packageName:port.packageName});
    },(name,line,quoted)=>{
      if(!name || name.startsWith('/') || name.length>1024)return;
      const near=quoted?relativeTo(path,name):null;
      const exact=near && entries.has(near);
      const target=exact?near:suffixes.get(name);
      if(!target){
        if(suffixes.get(name)===null)entry.omitted++;
        return;
      }
      if(edges.has(target) || path===target)return;
      edges.add(target);
      entry.headers.push({path:target,line,exact:!!exact});
      entries.get(target).usedBy.push({path,line,exact:!!exact});
    });
  }
  return entries;
}

// Check both graphs. Removing an include can disconnect a file entirely
// from the new tree and adding one can create a new dependency.
export function dependentFiles(graphs,changed) {
  const paths=new Set(changed),queue=[...paths];
  for(let i=0;i<queue.length;i++){
    for(const graph of graphs){
      for(const {path} of graph.get(queue[i])?.usedBy||[]){
        if(paths.has(path))continue;
        paths.add(path);queue.push(path);
      }
    }
  }
  return queue.slice(changed.length).sort();
}
