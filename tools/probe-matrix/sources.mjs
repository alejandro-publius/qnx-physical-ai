// Only --fetch or an explicit map request reads public files. Do not upload, execute or store any
// project text. Verify both the Git object and a separate SHA-256 before use.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import * as http from 'node:http';
import {listRecipes} from '../../lib/registry.mjs';
import {compileBundle} from '../../lib/engine.mjs';
import {matchSources, composeMatch, probeOrder, recipeForProbes} from '../../web/match.mjs';
import {comparison, examples} from '../../web/probe-timing.mjs';
import {archive} from './target/verify.mjs';

export const pins = JSON.parse(readFileSync(new URL('sources.json',import.meta.url),'utf8'));
// Map-only pins are independent of the probe study. No target times or
// test results can be attributed to these files.
const cockpit = JSON.parse(readFileSync(new URL('../../web/cockpit.json',import.meta.url),'utf8'));
const mapPins = cockpit.files.map(file=>({...file,project:cockpit.project,revision:cockpit.revision}));
const recipes = listRecipes();
const hash = (alg,bytes) => createHash(alg).update(bytes).digest('hex');

export function publicPath({project,revision,path}) {
  assert(/^[\w-]+\/[\w-][\w.-]*$/.test(project) && /^[0-9a-f]{40}$/.test(revision) &&
    path.split('/').every(p => /^[\w.+-]+$/.test(p) && p!=='.' && p!=='..'), 'Invalid public file pin');
  return `https://raw.githubusercontent.com/${project}/${revision}/${path}`;
}

function checkBytes(pin,bytes) {
  const blob = hash('sha1',Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes]));
  assert.equal(blob,pin.blob,'Git blob mismatch for '+pin.project);
  assert.equal(hash('sha256',bytes),pin.sha256,'File hash mismatch for '+pin.project);
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}

export function scan(pin, bytes) {
  const text = checkBytes(pin,bytes);
  const result = matchSources([{path:pin.path,text}],recipes);
  const recipe = composeMatch(result);
  assert.deepEqual(recipe.steps,pin.steps,'API families changed in '+pin.project);
  const hits = pin.steps.map(id=>result.hits.find(h=>h.step===id));
  assert.deepEqual(hits.map(({api,line})=>({api,line})),pin.examples,'Source references changed for '+pin.project);
  return {recipe, hits, top:result.matches[0]};
}

let proxyReady=false;
async function fetchSource(pin) {
  if(!proxyReady && process.env.HTTPS_PROXY){
    http.setGlobalProxyFromEnv?.();
    proxyReady=true;
  }
  const res = await fetch(publicPath(pin),{redirect:'error',signal:AbortSignal.timeout(20000)})
    .catch(()=>{ throw Error('Could not download '+pin.project+'. Check GitHub access or use --local ROOT.'); });
  if (!res.ok) throw Error('HTTP '+res.status+' for '+pin.project);
  const chunks=[];
  let size=0;
  for await(const bytes of res.body) {
    size+=bytes.byteLength;
    if(size>1024*1024)throw Error('Unexpected source size for '+pin.project);
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

// The client can select an existing public pin only. It cannot supply
// a URL, a filename, source text or executable instructions.
export async function inspectPublicFile(request,read=fetchSource) {
  const pin=request && Object.keys(request).join()==='sha256' &&
    [...pins,...mapPins].find(p=>p.sha256===request.sha256);
  if(!pin)throw Error('Choose a file from the public source index.');
  try {
    const bytes=await read(pin);
    if(mapPins.includes(pin))checkBytes(pin,bytes);
    else scan(pin,bytes);
    return {sha256:pin.sha256,text:bytes.toString('utf8')};
  } catch {
    throw Error('Could not fetch and verify '+pin.project+' at '+pin.revision.slice(0,10)+'. Open a local copy instead.');
  }
}

export async function checkSources(read, print = console.log) {
  const boots = archive();
  const sets = new Set();
  let exact = 0, missing = 0, extra = 0;
  for (const [i,pin] of pins.entries()) {
    publicPath(pin);
    const recipe = recipeForProbes(pin.steps);
    const match = read ? scan(pin,await read(pin,i)) : null;
    assert.deepEqual(recipe.steps,pin.steps);
    const {digest,files} = await compileBundle(recipe,'x86_64');
    assert.equal(hash('sha256',files['.qnxhub/runtime/probes.c']),
      hash('sha256',readFileSync(new URL('../../runtime/probes.c',import.meta.url))));
    sets.add(digest);
    for (const id of pin.steps) {
      const recorded = comparison(recipe.steps,id,examples[id],boots);
      assert.equal(recorded.guests.flatMap(g=>g.measurements).length,10);
    }
    if (match) {
      if (match.top.score===100) exact++;
      const preset = recipes.find(r=>r.id===match.top.id);
      const missed = pin.steps.filter(id=>!preset.steps.includes(id));
      const added = preset.steps.filter(id=>!pin.steps.includes(id));
      if (missed.length) missing++;
      if (added.length) extra++;
      print(`${pin.project} · ${pin.path} · ${match.top.id} ${match.top.score}% · `+
        match.hits.map(h=>h.api+'@'+h.line).join(', ')+
        (missed.length?' · missing '+missed.join(', '):'')+(added.length?' · extra '+added.join(', '):''));
    }
  }
  const counts = {files:pins.length, projects:new Set(pins.map(p=>p.project)).size, sets:sets.size};
  if (read) Object.assign(counts,{exact,missing,extra});
  return counts;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    const [mode,dir,...rest] = process.argv.slice(2);
    let read;
    if (mode === '--fetch' && dir===undefined) read = fetchSource;
    else if (mode === '--local' && dir && !rest.length) {
      read = pin => readFileSync(join(dir,pin.project,pin.revision,pin.path));
    } else if (mode!==undefined) throw Error('Use --fetch, --local ROOT or no arguments.');
    const result = await checkSources(read);
    console.log(read?'Scanned pinned source files':'Checked saved probe sets offline. Use --fetch to rescan public source.');
    console.log(result);
  } catch (e) {
    console.error(e.message.slice(0,240));
    process.exitCode = 2;
  }
}
