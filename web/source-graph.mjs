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
  device:['open','open64','devctl','devctlv','mmap_device_io','mmap_device_memory','InterruptAttachEvent','InterruptAttachThread','InterruptWait','InterruptDetach'],
  delivery:['MsgDeliverEvent','MsgRegisterEvent','MsgUnregisterEvent','SIGEV_INTR_INIT','SIGEV_THREAD_INIT'],
  schedule:['ThreadCtl','ThreadCtlExt','SchedSet','SchedGet','sched_yield','sched_setscheduler','sched_setparam','pthread_setschedparam','pthread_create','pthread_join','pthread_attr_setschedparam'],
  timer:['timer_create','timer_settime','timer_gettime','timer_delete','TimerCreate','TimerSettime','TimerDestroy','sleep','usleep'],
  queue:['mq_open','mq_close','mq_send','mq_receive','mq_timedsend','mq_timedreceive','mq_unlink'],
  graphics:['screen_create_context','screen_create_window','screen_create_window_buffers','screen_set_window_property_iv','screen_get_event','screen_post_window','screen_flush_context','screen_destroy_window','screen_destroy_context'],
}))for(const name of names)extras.set(name,kind);
for(const name of ['ChannelCreate','ChannelCreateExt','ChannelDestroy','ConnectAttach','ConnectDetach',
  'MsgDeliverEvent','MsgRegisterEvent','MsgUnregisterEvent','ThreadCtl','ThreadCtlExt','SchedGet','SchedSet',
  'InterruptAttachEvent','InterruptAttachThread','InterruptWait','InterruptDetach','TimerCreate','TimerSettime','TimerDestroy'])
  extras.set(name+'_r',extras.get(name));

// Only simple string arguments are evidence. A channel ID is local to
// its process, so two equal numbers or variables never create a link.
const resources=new Map([
  ['name_attach',['Service','Provider',1]],['name_open',['Service','Client',0]],
  ['resmgr_attach',['Device','Provider',2]],['open',['Device','Client',0]],['open64',['Device','Client',0]],
  ['shm_open',['Shared memory','Opens',0]],['mq_open',['Queue','Opens',0]]
]);
function namedResource(hit,text,start) {
  const spec=resources.get(hit.api);
  if(!spec || !Number.isInteger(start))return;
  const [kind,role,skip]=spec;
  let args=text.slice(start+1,start+512);
  for(let i=0;i<skip;i++){
    const arg=/^\s*(?:[&*]?\s*[A-Za-z_]\w*|0)\s*,/.exec(args);
    if(!arg)return;
    args=args.slice(arg[0].length);
  }
  const name=/^\s*"([A-Za-z0-9_.:/-]{1,200})"\s*[,)]/.exec(args)?.[1];
  if(!name || (kind==='Device' && !name.startsWith('/dev/')))return;
  return {name,kind,role,api:hit.api,line:hit.line};
}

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
    calls:[],libraries:[],headers:[],usedBy:[],omitted:0,unresolved:[],resources:[]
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
  const uses=new Map();
  for(const [path,entry] of entries) {
    const text=files[path].replace(/\r\n?/g,'\n'),edges=new Set(),apis=new Set(),libs=new Set(),names=new Set();
    scan(text,(hit,index)=>{
      const resource=namedResource(hit,text,index);
      if(resource){
        const key=resource.kind+'\0'+resource.name;
        const id=key+'\0'+resource.role;
        if(!names.has(id)){
          names.add(id);
          if(!uses.has(key))uses.set(key,[]);
          const sites=uses.get(key);
          sites.push({path,...resource});
          entry.resources.push({...resource,sites});
        }
      }
      if(apis.has(hit.api))return;
      apis.add(hit.api);
      entry.calls.push(hit);
    },extras);
    scanSource(text,(id,line,token)=>{
      if(!id||libs.has(id))return;
      const port=ports.find(p=>p.id===id);
      if(!port)return;
      libs.add(id);
      entry.libraries.push({id,line,token,name:port.name,packageName:port.packageName});
    },(name,line,quoted)=>{
      if(!name || name.length>1024)return;
      const near=quoted?relativeTo(path,name):null;
      const exact=near && entries.has(near);
      const target=exact?near:suffixes.get(name);
      if(!target){
        const ambiguous=suffixes.get(name)===null;
        if(ambiguous)entry.omitted++;
        if(quoted || ambiguous) {
          const possible=suffixes.get(name.split('/').at(-1));
          entry.unresolved.push({name,line,ambiguous,possible:possible && possible!==path?possible:null});
        }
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
