import { addressSources, addressCases, addressScore, addressVersion, addressHead, addressBase,
  addressHash, verifyAddressStudy } from './address.mjs';
import { compareAddressTargets, inspectAddressGuest } from './address-native.mjs';
import { recordings, sha } from '../replay/record.mjs';
import { parserCCheck } from './address-review.mjs';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const local = name => readFileSync(new URL(name,import.meta.url),'utf8');
export function revised(text) {
  const header = '/* Modified by QNX Hub to preserve padded decimals and check the entire option. */\n';
  return header + text.replace('void print_help(void)',local('number.h')+'\nvoid print_help(void)')
    .replace('addr = strtol(optarg, NULL, 0); // accepts 0x41 as well as 65',
      'if (!parse_number(optarg, &addr)) {\n        fprintf(stderr, "Invalid address\\n");\n        return 1;\n      }')
    .replace('bus = strtol(optarg, NULL, 0);',
      'if (!parse_number(optarg, &bus)) {\n        fprintf(stderr, "Invalid bus\\n");\n        return 1;\n      }');
}
export function units() {
  const sources=['base','proposal'].map((key,i)=>{
    const unit=local('upstream/'+key+'.c');
    if(sha(unit)!==addressSources[i]) throw Error('Changed upstream source for '+key);
    return unit;
  });
  return [...sources,revised(sources[1])];
}
export function execute(unit, cases) {
  const dir=mkdtempSync(join(tmpdir(),'hub-option-'));
  try {
    writeFileSync(join(dir,'source.c'),unit);
    writeFileSync(join(dir,'pca9685.h'),local('pca9685.h'));
    execFileSync('cc',['-std=c11','-D_DARWIN_C_SOURCE','-D_DEFAULT_SOURCE',
      '-O2','-Wall','-Wextra','-Werror','-I.','source.c','-o','probe'],{cwd:dir,timeout:20000});
    return cases.map(([field,text])=>{
      const child=spawnSync(join(dir,'probe'),[field,text,'0','0'],{cwd:dir,encoding:'utf8',timeout:2000,maxBuffer:1024});
      if (child.error || child.signal) throw Error('Probe interrupted.');
      if (child.status===1 && child.stdout==='' && child.stderr===(field==='-a'?'Invalid address\n':'Invalid bus\n')) return null;
      if (child.status!==0 || !/^[0-9]+ [0-9]+\n$/.test(child.stdout) || child.stderr) throw Error('Unexpected observation.');
      const [bus,address]=child.stdout.trim().split(' ').map(Number);
      if ((field==='-a' && bus!==1) || (field==='-b' && address!==64)) throw Error('Other option changed.');
      return field==='-a'?address:bus;
    });
  } finally { rmSync(dir,{force:true,recursive:true}); }
}
export async function reproduce(log=console.log) {
  const cases=addressCases();
  const sources=units();
  const rows=sources.map((code,i)=>{
    const name=['Original','PR #11','Hub follow-up'][i];
    const values=execute(code,cases), score=addressScore(values);
    log(name+'   '+score.count+'/'+cases.length+' match   65 → '+values[65]+'   0x41 → '+values[193]+'   065 → '+values[321]+'   bus 08 → '+values[392]);
    return {sha256:sha(code),values};
  });
  if (addressScore(rows[2].values).failures.length) throw Error('Unexpected failure in the follow-up.');
  return {schema:addressVersion,contract:await addressHash(cases),base:addressBase,head:addressHead,
    observer:sha(local('pca9685.h')),rows};
}

export async function reviewAddress() {
  const host = JSON.parse(local('address-recording.json'));
  const study = await verifyAddressStudy(host);
  const source = JSON.parse(local('../replay/boots.json'));
  recordings(source);
  assert.deepEqual(units().map(sha),host.rows.map(row=>row.sha256));
  assert.equal(sha(local('pca9685.h')),host.observer);
  const counts = [];
  for (const [i,boot] of source.entries()) {
    const native = await inspectAddressGuest({serial:boot.serial, build:boot.manifest,
      manifest:local('boot'+(i+1)+'.sha256')},JSON.parse(boot.capture));
    const comparison = compareAddressTargets(host,native);
    assert.equal(comparison.matched,comparison.compared);
    counts.push(comparison.matched);
  }
  return {counts, head:host.head, cases:study.cases, values:study.rows.map(r=>r.values),
    repaired:study.repaired.length, lost:study.lost.length, scores:study.scores.map(s=>s.count),
    check:parserCCheck(study,321)};
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const fresh = await reproduce();
  const review = await reviewAddress();
  assert.deepEqual(fresh,JSON.parse(local('address-recording.json')));
  console.log('QNX 8 guest observations matching the host by boot:',review.counts);
}
