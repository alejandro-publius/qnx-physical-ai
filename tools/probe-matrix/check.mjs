// Recompute a UI comparison from the guest consoles. The user's source is
// inspected locally. A review contains measurements of Hub probes only.
import {basename} from 'node:path';
import {parseArgs} from 'node:util';
import {readSmall} from '../../lib/files.mjs';
import {matchSources, composeMatch, SOURCE_LIMITS} from '../../web/match.mjs';
import {checkComparison, comparison, microseconds} from '../../web/probe-timing.mjs';
import {archive} from './target/verify.mjs';

function run({values:{review, probe, limit}, positionals:files}) {
  const captures = archive();
  if (review !== undefined && !files.length && probe===undefined && limit===undefined)
    return checkComparison(JSON.parse(readSmall(review,32768)),captures);
  if (review === undefined && files.length && files.length<=SOURCE_LIMITS.files && probe && limit) {
    const sources = [];
    let total = 0;
    for (const file of files) {
      const text = readSmall(file,SOURCE_LIMITS.fileBytes);
      total += Buffer.byteLength(text);
      if (total>SOURCE_LIMITS.totalBytes) throw Error('Selected files exceed 4 MiB.');
      sources.push({path:basename(file),text});
    }
    const {steps} = composeMatch(matchSources(sources,[]));
    if (!steps.includes(probe)) throw Error('Choose one of the matched probes · ' + steps.join(', '));
    return comparison(steps,probe,microseconds(limit),captures);
  }
  throw Error('Use --review FILE or --probe ipc --limit 100 examples/mailbox.c. Limit is in µs.');
}

try {
  const args = parseArgs({
    allowPositionals:true, options:{
      review:{type:'string'}, json:{type:'boolean'}, probe:{type:'string'}, limit:{type:'string'}
    }
  });
  const review = run(args);
  const {probe, budgetNs, guests} = review;
  const ok = guests.every(g=>g.measurements.every(m=>m.met));
  if (args.values.json) console.log(JSON.stringify(review,null,2));
  else {
    console.log('QNX 8.0.0 x86_64 QEMU · 500 samples per Hub probe · ' + review.steps.join(' + '));
    console.log(`${probe} p99 limit ${budgetNs/1000} µs`);
    for (const {cpu, measurements} of guests) {
      const readings = measurements.map(m=>m.p99/1000).join(', ');
      console.log(`${cpu} vCPU${cpu===2?'s':''} · ${measurements.filter(m=>m.met).length}/5 met · ${readings} µs`);
      for (const m of measurements) if (!m.met)
        console.log(`  Over by ${(m.p99-budgetNs)/1000} µs · x86_64-${cpu}/serial.log line ${m.line} · PID ${m.pid}`);
    }
    console.log(ok ? 'PASS · all ten p99 values met the limit' : 'BLOCK · at least one p99 exceeded the limit');
  }
  process.exitCode = ok ? 0 : 1;
} catch (err) {
  console.error('Cannot check timing · ' + err.message.slice(0,180));
  process.exitCode = 2;
}
