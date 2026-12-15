/* Run in QNX-Hub: NODE_PATH=… node ../checks/preview/build.cjs
 * Packages the actual app, verified repository recordings and local-only tools.
 * No server, session key, host settings or private run history are read into the export.
 */
const fs = require('node:fs'), path = require('node:path'), {createHash} = require('node:crypto');
const {pathToFileURL} = require('node:url');
const {JSDOM}=require('jsdom'), esbuild=require('esbuild');
const read=file=>fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
const load=file=>import(pathToFileURL(path.resolve(file)));
const str=JSON.stringify;
const svg=name=>'data:image/svg+xml;base64,'+fs.readFileSync('web/'+name).toString('base64');
const images=text=>text.replace(/\/(icon\.svg|chip\.svg|helix\.svg)/g,(_,name)=>svg(name));
function part(file, start, end){
  const text=read(file), i=text.indexOf(start), j=text.indexOf(end,i+1);
  if(i<0||j<0)throw Error('Unable to locate '+file+' at '+start);
  return text.slice(i,j);
}
const build = async(contents,options={})=>(await esbuild.build({
  stdin:{contents, resolveDir:process.cwd()}, write:false, bundle:true, platform:'browser', format:'esm',
  nodePaths:process.env.NODE_PATH?.split(path.delimiter), target:'es2022', charset:'utf8',legalComments:'inline',...options
})).outputFiles[0].text;

// The same recipe validator, runner template, manifest, ZIP writer, report
// checks and change parser as the server. The only inputs are embedded text
// and files opened by the developer. No commands or filesystem writes.
async function offlineCore(){
  const {compileBundle}=await load('lib/engine.mjs');
  const {zip}=await load('lib/archive.mjs');
  const labFiles=Object.fromEntries(['model.mjs','run.sh','relay.c','evidence.mjs','cli.mjs'].map(x=>[x,read('genome/'+x)]));
  const sources=Object.fromEntries(['lib/installed-run.mjs','lib/evidence.mjs','runtime/run.sh','runtime/probes.c'].map(x=>[x,read(x)]));
  return build(`
    import {Buffer} from 'buffer/';
    import CRC32 from 'crc-32';
    import SHA256 from 'sha.js/sha256';
    import {verifyReport,compareReports} from './lib/evidence.mjs';
    const crc32=body=>CRC32.buf(body)>>>0;
    const createHash=()=>new SHA256();
    const sourceMap=${str(sources)},source=path=>sourceMap[path];
    ${part('lib/registry.mjs','const CATEGORIES','function directory(').replaceAll('export ','')}
    ${part('lib/installed-run.mjs','export const workflowPath','export function readText').replaceAll('export ','')}
    ${part('lib/installed-run.mjs','function workflowFor','function verify(').replaceAll('export ','')}
    ${compileBundle}
    ${zip}
    import {simulate,encodePackets} from './genome/model.mjs';
    const labSource=${str(labFiles)};
    const genomeBundle=(()=>{
      const source=name=>labSource[name];
      ${part('genome/bundle.mjs','const sources','// The ZIP')}
      ${read('genome/bundle.mjs').split('function workflowFor').slice(1).map(x=>'function workflowFor'+x).join('').replaceAll('export ','')}
      return genomeBundle;
    })();
    const verifyLab=(()=>{
      const source=name=>Buffer.from(labSource[name]);
      ${part('genome/evidence.mjs','const SCHEMA','function readBounded')}
      ${part('genome/evidence.mjs','const modelHash','function runRelay')}
      ${part('genome/evidence.mjs','export function verifyExperiment(report)','export function verifyExperimentFile').replaceAll('export ','')}
      return verifyExperiment;
    })();
    const TARGETS=['host','x86_64','aarch64le'];
    function recipe(ref){
      const [id,version]=ref.split('@');
      const list=Object.hasOwn(catalog.versions,id)?catalog.versions[id]:[];
      const r=list.find(v=>version===undefined||version===v.version);
      if(!r)throw Error('This release is not in the offline catalog.');
      return r;
    }
    ${part('lib/hub.mjs','async function check(report','async function run(input)')}
    const hub={recipe,check,run(){throw Error(localOnly);}};
    const same=(a,b)=>a===b||(a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&
      Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k])));
    ${part('lib/changes.mjs','const digest = obj','function directory(')}
    const changes=(()=>{
      ${part('lib/changes.mjs','function compare(base','async function accept(input)')}
      return {inspect,prepare};
    })();
    setPost(async(path,body)=>{
      switch(path){
        case '/api/genome/bundle':return genomeBundle(body.config,body.target);
        case '/api/genome/zip':return zip((await genomeBundle(body.config,body.target)).files);
        case '/api/genome/import':{
          const entry={report:verifyLab(body.report),source:'import',key:String(nextImport())};
          labRows.unshift(entry);labRows.length=Math.min(labRows.length,40);return entry;
        }
        case '/api/validate':return validateRecipe(body.recipe);
        case '/api/bundle':return compileBundle(body.recipe,body.target);
        case '/api/zip':return zip((await compileBundle(body.recipe,body.target)).files);
        case '/api/changes/inspect':return changes.inspect(body.change);
        case '/api/changes/prepare':return changes.inspect(await changes.prepare(body));
        case '/api/import':{
          const record={...await check(body.report,body.recipe),source:'import',key:String(nextImport())};
          historyRows.unshift(record);historyRows.length=Math.min(historyRows.length,100);
          return record;
        }
        case '/api/compare':{
          const {before,after}=body;
          return compareReports((await check(before.report,before.recipe)).report,(await check(after.report,after.recipe)).report);
        }
        default: throw Error(localOnly);
      }
    });
  `,{minify:true});
}

function offlineRuntime(data,assets,programs,integrated) {
  const tool=new URLSearchParams(location.search).get('tool')||'workspace';
  const page=Object.hasOwn(programs,tool)?tool:'workspace';
  const localOnly='To run checks on your host or save a release, run node hub.mjs serve in the QNX-Hub folder and open the URL in your terminal.';
  const catalog=data['/api/catalog'], historyRows=data['/api/history'], labRows=data['/api/genome/history'];
  let importIndex=0, post=()=>{throw Error(localOnly)};
  const setPost=fn=>{post=fn};
  async function fetch(path, options={}) {
    try{
      const payload=options.body ? await post(path,JSON.parse(options.body)) :
        Object.hasOwn(data,path) ? data[path] :
        Object.hasOwn(assets,path) ? Uint8Array.from(atob(assets[path]),c=>c.charCodeAt(0)) : undefined;
      if(payload===undefined)throw Error(localOnly);
      if(payload instanceof Uint8Array)return new Response(payload,{headers:{'Content-Type':'application/zip'}});
      if(typeof payload==='string')return new Response(payload,{headers:{'Content-Type':'text/plain;charset=utf-8'}});
      return new Response(JSON.stringify(payload),{headers:{'Content-Type':'application/json'}});
    } catch(e) {return new Response(JSON.stringify({error:e.message}),{status:400});}
  }
  const offlineActions=new Set(['publish','review','community-accept','g-run']);
  function route(a){
    const link=a.getAttribute('href');
    if(!link?.startsWith('/'))return;
    if(link.startsWith('/#'))a.setAttribute('href',(page==='workspace'?'':'?tool=workspace')+link.slice(1));
    else if(link.startsWith('/select.html'))a.setAttribute('href',integrated?'?tool=review'+(link.slice(12)||'#select'):'QNX-Hub-Review.html'+link.slice(12));
    else if(link==='/mailbox.c'){
      a.download='mailbox.c';a.href='data:text/plain;charset=utf-8,'+encodeURIComponent(data[link]);
    } else if(/^\/\w+\.html(?:#|$)/.test(link)){
      const [view,hash]=link.slice(1).split('#');
      a.setAttribute('href','?tool='+view.slice(0,-5)+(hash?'#'+hash:''));
    }
  }
  function update(node) {
    if(node.nodeType!==1)return;
    if(node.matches('a[href]'))route(node);
    node.querySelectorAll('a[href^="/"]').forEach(route);
    for(const button of node.querySelectorAll('[data-act]'))if(offlineActions.has(button.dataset.act))button.title=localOnly;
  }
  // New links are attached by the app on every filter and route change.
  new MutationObserver(records=>records.forEach(r=>r.addedNodes.forEach(update)))
    .observe(document.body,{childList:true,subtree:true});
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[href]');if(a)route(a);
    if(page==='patch'&&e.target.closest('#repeat')){
      e.preventDefault();e.stopImmediatePropagation();
      document.getElementById('kit').click();
    }
  },true);
  const program=programs[page];
  if(page!=='workspace'){
    document.documentElement.removeAttribute('data-workspace');
    document.title=program.title;
    document.querySelector('style').textContent=program.css;
    document.body.innerHTML=program.body;
  }
  update(document.body);
  return program.run({fetch,localOnly,offlineActions,catalog,historyRows,labRows,setPost,nextImport:()=>++importIndex});
}

async function main(){
  const {createHub}=await load('lib/hub.mjs'),hub=createHub({data:path.join(__dirname,'empty')});
  const {env,...catalog}=hub.catalog();
  const {campaign}=await load('lib/campaign.mjs'), {exchange}=await load('lib/changes.mjs');
  const community={...await campaign(hub),...await exchange(hub).list()};
  const {reviewAddress}=await load('runtime/address/study.mjs');
  const {releaseData,releaseKit}=await load('lib/release.mjs');
  const {patchReport,patchKit}=await load('lib/patch.mjs');
  const data={
    '/api/catalog':{...catalog,env:{}},'/api/community':community,'/api/history':[],'/api/genome/history':[],
    '/api/address':await reviewAddress(),'/api/replay':releaseData(),'/api/patch':patchReport(undefined,false),
    '/api/guard':read('runtime/replay/guard.mjs'),'/mailbox.c':read('examples/mailbox.c'),'/genome/relay.c':read('genome/relay.c')
  };
  const {portKit,portBaselines}=await load('lib/port-kits.mjs');
  data['/api/port-baselines']=portBaselines();
  const {ports}=await load('web/port-catalog.mjs');
  for (const {id} of ports) data['/api/ports/'+id]=portKit(id);
  const assets={'/api/replay/kit':releaseKit().toString('base64'),'/api/patch/kit':patchKit().toString('base64')};
  const {repairLibrary}=await load('lib/repairs.mjs');
  const {emptyHead}=await load('web/repair-model.mjs');
  const {selectionData}=await load('lib/selection.mjs');
  data['/api/repairs']={library:repairLibrary(),head:emptyHead(),releases:[],portable:true};
  const {comparisons}=await load('lib/reproduce.mjs');
  const {extensionZip}=await load('lib/companion.mjs');
  data['/api/comparisons']={...await comparisons(),portable:true};
  assets['/api/companion.vsix']=(await extensionZip()).toString('base64');
  assets['/api/repairs/kit']=selectionData().kit.toString('base64');
  const core=await offlineCore();
  const trace=(await load('lib/trace.mjs')).tracePage();
  const challenge=(await load('tools/review-challenge/page.mjs')).challengePage();
  const pages={workspace:read('web/index.html'),release:read('web/release.html'),patch:read('web/patch.html'),
    twins:read('web/twins.html'),trace:trace.html,challenge:challenge.html};
  for(const page of ['receiver','priority','pulse'])pages[page]=(await load('lib/'+page+'.mjs'))[page+'Page'](true).html;
  const programs=[];
  let mainBody,mainCss,mainTitle;
  for(const [page,html] of Object.entries(pages)){
    const dom=new JSDOM(html), d=dom.window.document;
    const css=esbuild.transformSync(images(Array.from(d.querySelectorAll('style,link[rel=stylesheet]'),el=>el.href?read('web'+el.getAttribute('href')):el.textContent).join('\n')),{loader:'css',charset:'utf8',target:'chrome100',minifyWhitespace:true}).code;
    if(page==='workspace'){
      const setup=d.querySelector('[data-act="env"]');
      if(setup?.querySelector('#env'))setup.innerHTML='Offline preview<span id="env" hidden></span>';
    }
    if(page==='patch'){
      d.getElementById('repeat').removeAttribute('title');
      d.getElementById('repeat').textContent='Download kit';
      d.getElementById('kit').hidden=true;
    }
    if(page==='trace')d.querySelector('header a.brand').href='/#home';
    if(page==='priority'){
      const brand=d.querySelector('header nav strong');
      brand.innerHTML='<a href="/#home" style="font-size:inherit;color:inherit" aria-label="QNX Hub home">QNX Hub</a>';
    }
    const js=[];
    for(const el of d.querySelectorAll('script:not([type="application/json"])')){
      const src=el.getAttribute('src');
      if(src?.endsWith('.mjs')){
        const entry='import "./web'+src+'";';
        js.push(await build(entry,{plugins:[{name:'local-files',setup(b){
          b.onResolve({filter:/^\.\/genome\//},args=>({path:path.resolve(args.path)}));
          b.onResolve({filter:/^\.\/review-return\.mjs$/},()=>({path:path.resolve('twins/bench/i2c/review-return.mjs')}));
          b.onLoad({filter:/\/web\/(app|icons|community|genome)\.mjs$/},args=>{
            let s=images(read(args.path));
            if(args.path.endsWith('/app.mjs')){
              s=s.replace(/\$\('#env'\)\.innerHTML\s*=\s*\x60[^\x60]+\x60;/,"$('#env').textContent='';")
                .replace(/catalog\.env\.compiler && catalog\.env\.bash \? 'Host ready' : 'Check setup'/g,"'Offline preview'")
                .replace('const act = el.dataset.act;',`const act = el.dataset.act;
                  if(act==='env')return modal('Offline preview','<p>Browse recorded results, download workflows, and review reports in this tab.</p><p>'+localOnly+'</p>');
                  if(offlineActions.has(act))throw Error(localOnly);`)
                .replace('Test the wrapper on this host','View the recorded wrapper test')
                .replace('Compare your last 100 reports.','Compare up to 100 reports you’ve imported in this tab.')
                .replace('Run the POSIX baseline on your host or import a report from your runner.', 'Import a report from your runner to view the results here.');
            }
            s=s.replace(/const token\s*=\s*document\.querySelector\('meta\[name=hub-session\]'\)\?\.content;/,"const token=true;")
              .replace("example ? 'Local example' :", "example ? '' :")
              .replace("<details ${previous?.runner ? 'open' : ''}>","<details open>")
              .replace('This example runs checks on your host. Hub keeps the results local.', 'Select Get host kit to download the workflow. Run it on your host, then attach the report here.');
            return {contents:require('./portable-ui.cjs')(s,args.path),loader:'js'};
          });
        }}]}));
      } else js.push(src?read('web'+src):el.textContent);
      el.remove();
    }
    const body=images(d.body.innerHTML).trim();
    if(page==='workspace'){mainBody=body;mainCss=css;mainTitle=d.title;}
    const props=page==='workspace'?'':`title:${str(d.title)},body:${str(body)},css:${str(css)},`;
    programs.push(`${page}:{${props}run:async function(runtime) {
      "use strict"; const {fetch,localOnly,offlineActions,catalog,historyRows,labRows,setPost,nextImport}=runtime;
      ${page==='workspace'?'{'+core+'}':''}
      ${js.map(code=>'await (async()=>{\n'+code+'\n})();').join('\n')}
    }}`);
    dom.window.close();
  }
  function packageView(integrated){
  const body=(`(${offlineRuntime})(${str(data)},${str(assets)},{${programs.join(',\n')}},${integrated});`).replace(/<\/script/ig,'<\\/script').replaceAll('\r\n','\n');
  const digest=createHash('sha256').update(body).digest('base64');
  const frames=trace.policy.match(/'sha256-[^']+'/g).join(' ');
  const policy=`default-src 'none'; script-src 'sha256-${digest}' ${frames}; style-src 'unsafe-inline'; img-src data:; frame-src about: blob:; base-uri 'none'; form-action 'none'; connect-src 'none'`;
  const result=`<!doctype html>
<html lang="en" data-workspace><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="hub-session" content="">
<title>${mainTitle}</title>
<link rel="icon" href="${svg('icon.svg')}"><style>${mainCss}</style></head>
<body>${mainBody}<script>${body}</script></body></html>`;
  new (require('node:vm').Script)(body);
  return result;
  }
  const {reviewGzip}=await load('scripts/review-gzip.mjs');
  const combined=require('./integrate.cjs')(packageView(true),reviewGzip);
  fs.writeFileSync(path.join(__dirname,'QNX-Hub-Offline.html'),combined);
  console.log('QNX-Hub-Offline.html',Buffer.byteLength(combined),'bytes');
  const result=packageView(false);
  const file=path.join(__dirname,'QNX-Hub.html');
  fs.writeFileSync(file,result);
  console.log(file,Buffer.byteLength(result),'bytes',catalog.recipes.length,'workflows',community.entries.length,'verified recordings',Object.keys(pages));
}
main().catch(e=>{console.error(e);process.exitCode=1});
