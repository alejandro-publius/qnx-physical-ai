import {reproduce} from '../lib/reproduce.mjs';
import * as http from 'node:http';

try {
  const [id,...args]=process.argv.slice(2);
  const json=args.at(-1)==='--json';
  if(json)args.pop();
  const upstream=args.length===1 && args[0]==='--fetch';
  if(upstream && process.env.HTTPS_PROXY)http.setGlobalProxyFromEnv?.();
  const folder=args.length===2 && args[0]==='--folder' && args[1];
  if(!['phila','display'].includes(id) || (args.length && !upstream && !folder))
    throw Error('node scripts/reproduce.mjs display|phila [--fetch | --folder DIR] [--json]');
  const run=await reproduce(id,{upstream,folder});
  if(json)console.log(JSON.stringify(run));
  else {
    console.log(run.repository+' · '+run.system+' host · '+run.origin);
    for(const [i,c] of run.cases.entries()) {
      console.log(i?'After':'Before',c.ref, 'input SHA-256',c.source,run.copy===i?'(your copy)':'');
      console.log(c.rows.join('\n'));
      console.log(c.agrees?'Matches saved observations.':'DIFFERS from the recording.');
    }
    console.log('Agreement reproduces the earlier failure too. This run used the host C compiler.');
  }
  if(!json && run.cases.some(c=>!c.agrees))process.exitCode=1;
} catch(error) {
  console.error(error.message);
  process.exitCode=2;
}
