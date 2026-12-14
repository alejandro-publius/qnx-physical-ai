import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { sha } from '../replay/record.mjs';
import { readSmall } from '../../lib/files.mjs';
import { makeSuite, labels, read, inspect, code, sample, receiverKit } from './suite.mjs';
import { evaluate, guardSource } from '../../web/receiver-model.mjs';

export function reproduce(suite) {
  const cwd = mkdtempSync(join(tmpdir(),'hub-receiver-'));
  try {
    writeFileSync(join(cwd,'cases.h'),code(suite));
    for (const file of ['runner.c','adapter.c']) writeFileSync(join(cwd,file),read(file));
    const execute = (fault, source) => {
      execFileSync('cc',['-std=c11','-Wall','-Wextra','-Werror','-O2','-DFAULT='+fault,
        source,'adapter.c','-o','study'],{cwd,timeout:15000});
      const res = spawnSync('./study',[],{cwd,encoding:'utf8',timeout:5000,maxBuffer:32000});
      assert.equal(res.status,fault ? 1 : 0, res.stderr || 'Unexpected C verdict');
      return res.stdout;
    };
    const results = labels.map((_,i)=>JSON.parse(execute(i,'runner.c')));
    const {runs,plan} = inspect(suite,results);
    writeFileSync(join(cwd,'regression.c'),guardSource(suite,plan.ids));
    for (let i=0; i<labels.length; i++) execute(i,'regression.c');
    const recording={adapter:sha(read('adapter.c')),runner:sha(read('runner.c')),results};
    const summary = {suite:suite.id,baseline:suite.original,generated:suite.cases.length-suite.original,
      plan, policies:labels.map(([name],i)=>({name,baselineFailures:runs[i].original,
        generatedFailures:runs[i].extra,hiddenAtEnd:runs[i].hidden}))};
    return {recording,summary};
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, file, ...rest] = process.argv.slice(2);
  const suite=makeSuite();
  if (rest.length) throw Error('Unexpected arguments');
  if (mode==='--verify' && file) {
    const result=JSON.parse(readSmall(file,32768));
    const run=evaluate(suite,result);
    const first=run.failures[0];
    console.log(JSON.stringify({target:result.target,passed:!first,failures:run.failures.length,
      hiddenAtEnd:run.hidden,shortest:first && {...first,events:suite.cases[first.index]}},null,2));
    if(first) process.exitCode=1;
  } else if (mode==='--kit' && file) {
    writeFileSync(file,receiverKit(),{flag:'wx'});
  } else if (!mode || (mode==='--record' && !file)) {
    const {recording,summary}=reproduce(suite);
    if (mode==='--record') writeFileSync(new URL('host.json',import.meta.url),JSON.stringify(recording,null,2)+'\n');
    assert.deepEqual(sample(suite).results,recording.results);
    console.log(JSON.stringify(summary,null,2));
  } else throw Error('Use no arguments, --verify result.json, --kit new.zip or --record.');
}
