import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {copyExample,fieldCallers,planCopies} from '../twins/bench/i2c/checkout/copies.mjs';
import {sha} from '../twins/bench/i2c/matrix.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';

export function reuseExamples(model,original){
  const manifest=JSON.parse(readFileSync(new URL('../docs/reuse.json',import.meta.url),'utf8'));
  const blob=text=>createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex');
  const seen=new Set();
  const fieldRepo='VActTechnologies/QNX_Projects';
  for(const project of manifest.projects){
    if(!/^[\w.-]+\/[\w.-]+$/.test(project.repo)||!(/^[\da-f]{40}$/.test(project.commit))||seen.has(project.repo))
      throw Error('Invalid public sample reference.');
    seen.add(project.repo);
    const files=copyExample(project,original);
    const expected=new Map(project.paths.map(p=>[p,manifest.blob]));
    for(const row of project.samples||[])expected.set(row.path,row.blob);
    if(files.size!==project.paths.length+(project.samples?.length||0))throw Error('Duplicate public path.');
    for(const [path,content] of files)
      if(blob(content)!==expected.get(path))throw Error('Pinned file identity changed in '+project.repo);
    // The public manifest must describe exactly the variants recognized by
    // the offline planner. Their callers are supplied only at scan time.
    if(project.repo===fieldRepo){
      const header=original['common/rpi_i2c/public/rpi_i2c.h'];
      if(project.commit!=='31485c4f5e2939fa5c1baa7792ef25aeddae86b5'||project.headerBlob!==blob(header)||
         !isDeepStrictEqual(project.variants,fieldCallers)||!isDeepStrictEqual(project.paths,fieldCallers.map(v=>v.library))||
         fieldCallers.some(v=>sha(header)!==v.headerSha256||sha(files.get(v.library))!==v.librarySha256))
        throw Error('The downstream caller pins differ from the scanner.');
    }else if(project.variants)throw Error('Unexpected downstream caller pins.');
    const result=planCopies(model,original,diff,files);
    if(!result.patch||result.matches.length!==project.paths.length)throw Error('Incomplete public example.');
  }
  if(!seen.has(fieldRepo))throw Error('Missing downstream caller pins.');
  return manifest;
}
