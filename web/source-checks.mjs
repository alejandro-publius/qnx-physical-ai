import {matchSources,probeOrder,rankProbes,SOURCE_LIMITS} from './match.mjs';
import {digest} from './repair-model.mjs';

const names={clock:'Clock',mutex:'Mutex',pipe:'Pipe',shm:'Shared memory',ipc:'Messages',pulse:'Pulses'};
const labels=steps=>steps.map(id=>names[id]).join(', ');
const only=(left,right)=>left.filter(id=>!right.includes(id));

export function compareProbes(before,after){
  return {kept:before.filter(id=>after.includes(id)),added:only(after,before),removed:only(before,after)};
}

export async function compareFile(pin,bytes) {
  if(!bytes.byteLength || bytes.byteLength>SOURCE_LIMITS.fileBytes)throw Error('Choose one non-empty C or C++ file up to 1 MiB.');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const {hits}=matchSources([{text,path:pin.path}],[]);
  const steps=probeOrder.filter(id=>hits.some(x=>x.step===id));
  const same=await digest(bytes)===pin.sha256;
  return {same,steps,hits,...compareProbes(pin.steps,steps)};
}

export function sourceChecks(entry,h,recipes){
  if(!entry.files?.length)return '';
  return `<section class="file-checks"><h2>Which tests fit this code?</h2>
    <p>These calls suggest what to measure. The recordings cover Hub’s test programs on QNX 8. We did not run this application.</p>
    ${entry.files.map((pin,n)=>{
      const top=rankProbes(new Set(pin.steps),recipes)[0];
      const recipe=recipes.find(r=>r.id===top?.id);
      const missing=recipe?only(pin.steps,recipe.steps):[];
      const extra=recipe?only(recipe.steps,pin.steps):[];
      const url='https://github.com/'+pin.project+'/blob/'+pin.revision+'/'+pin.path;
      const hint=missing.length ? 'It leaves out '+labels(missing)+'.' :
        extra.length ? 'It also measures '+labels(extra)+'.' : 'It covers the same operations.';
      return `<div class="file-case"><h3>${h(pin.path.split('/').at(-1))}</h3>
        <ul>${pin.examples.map(({api,line},i)=>`<li><a href="${h(url)}#L${line}" target="_blank" rel="noopener noreferrer">
          <code>${h(api)}</code> · line ${line}</a><span>${names[pin.steps[i]]}</span></li>`).join('')}</ul>
        ${recipe?`<p>Closest workflow · <b>${h(recipe.name)}</b>. ${hint}</p>`:''}
        <div class="row"><button class="blue" data-source-runs="${n}">See QNX probe times</button>
          <button data-source-file="${n}">Compare my copy</button></div>
        <details><summary>Source revision and file hash</summary>
          <p>${h(pin.path)}</p><code>Git · ${h(pin.revision)}<br>SHA-256 · ${h(pin.sha256)}</code>
        </details>
      </div>`;
    }).join('')}
    <p class="tiny">Select a C or C++ file up to 1 MiB to compare its calls. The file stays in this tab. The matcher skips comments and cannot expand macros.</p>
    </section>`;
}

export function bindChecks(root,entry,{h,chooseFile,modal,timings}) {
  const show=(pin,result)=>{
    if(!root.isConnected)return;
    const steps=result?.steps ?? pin.steps;
    const row=(title,ids)=>ids.length ? `<div><b>${title}</b> ${labels(ids)}</div>` : '';
    const report=result ? `<div class="file-report">
      <h3>${result.same?'Exact file match':'Different source file'}</h3>
      ${row('Still detected',result.kept)}${row('Newly detected',result.added)}${row('No longer detected',result.removed)}
      ${!result.same && !result.added.length && !result.removed.length?'<p>The files differ but the matcher selected the same tests.</p>':''}
      ${result.hits.length?`<details><summary>Calls in your file</summary>
        ${result.hits.map(hit=>`<div><code>${h(hit.api)}</code> · line ${hit.line}</div>`).join('')}</details>`:''}
    </div>`:'';
    modal(result?'Compare my copy':'QNX probe times',`<div class="file-review">
       <p>${h(pin.project)} · ${h(pin.path.split('/').at(-1))} · ${h(pin.revision.slice(0,7))}</p>
       ${report}
       ${steps.length?`<p>Selected checks · ${labels(steps)}. The timings below come from Hub’s probes. They cannot tell you how fast the application runs.</p>
         <section class="probe-timing"></section>`:'<p>No supported calls were detected. Inspect the code before dropping any tests.</p>'}
    </div>`,true);
    if(steps.length)timings(steps);
  };
  for(const button of root.querySelectorAll('[data-source-runs]')){
    button.onclick=()=>show(entry.files[button.dataset.sourceRuns]);
  }
  for(const button of root.querySelectorAll('[data-source-file]')){
    button.onclick=()=>chooseFile('.c,.h,.cc,.cpp,.hpp,.hh,.cxx,.hxx',async([file])=>{
      if(file.size>SOURCE_LIMITS.fileBytes)throw Error('Choose a file up to 1 MiB.');
      const pin=entry.files[button.dataset.sourceFile];
      const result=await compareFile(pin,new Uint8Array(await file.arrayBuffer()));
      if(root.isConnected)show(pin,result);
    });
  }
}
