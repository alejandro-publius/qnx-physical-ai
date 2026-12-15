// Pure. The browser and CLI both review the original rows using the Hub's comparison.
import {recoveryComparison} from '../../twins/bench/i2c/recovery/compare.mjs';
import {checkConsole} from '../../twins/bench/i2c/recovery/review.mjs';

export function createReview({apps, samples, sha256, runs}) {
  function requireRow(ok, message) {
    if (!ok) throw Error(message);
  }
  const lines = apps.trimEnd().split('\n');
  const header = /^HUB-START ([0-9a-f]{32}) ([0-9a-f]{64})$/.exec(lines[0]);
  const target = lines[1];
  requireRow(header && lines.at(-1) === 'HUB-END ' + header[1] &&
    target === 'QNX 8.0.0 x86_64' && lines.length === 899, 'Incomplete or wrong-target QNX capture.');
  requireRow(samples.map(s => s.id).join() === '1,5,6,2,4,7,8', 'Unexpected sample list.');
  const ids = new Set([header[1]]);
  // Caller edit bits in the order of the final four samples above.
  const callers = new Map([2,4,8,16].map((bit,i) => [bit,samples[i+3].name]));
  let clean = 0;

  // Each sample's control immediately precedes its service exit. Check both
  // process exits and the read's actual result before interpreting a return.
  const table = Array.from({length:64}, (_, mask) => ({mask, rows:samples.map(({id}, j) => {
    const index = 2 + mask * 14 + j * 2;
    const raw = lines.slice(index, index + 2);
    const [control, fault] = raw.map(line => line.split(' '));
    const [, bin, , , , calls, , error, result, cached, lock, next, retry, last, exit] = fault;
    const key = [mask, bin];
    requireRow(/^(?:[0-9]|[1-3]\d|4[0-3])$/.test(bin) && /^[1-9]\d{0,6}$/.test(calls) &&
      raw[0] === [...key,0,'APP',id,calls,0,0,0,0,0,73,0,0,0].join(' '),
      'Invalid clean control at apps.txt line ' + (index + 1));
    clean++;
    requireRow(raw[1] === [...key,1,'APP',id,calls,9,error,result,cached,lock,next,retry,last,exit].join(' ') &&
      ['0','-4'].includes(error) && ['0','1'].includes(result) && result === exit &&
      (error === '-4' || exit === '0') &&
      ['0 0 73 0 0','1 16 0 99 99'].includes([cached,lock,next,retry,last].join(' ')),
      'Invalid service exit at apps.txt line ' + (index + 2));
    return {id,bin:+bin,normal:+control[7],clean:+control[14],controlRead:+control[11],
      error:+error,failure:+exit,cached:+cached,lock:+lock,next:+next,raw,line:index+2};
  })}));

  requireRow(runs.length === 3, 'Missing compact recordings.');
  for (const run of runs) {
    const check = checkConsole(run.block, [{id:run.id,compact:true}], table);
    requireRow(!ids.has(check.token) && check.runs === 88, 'Expected 88 observations on a distinct boot.');
    ids.add(check.token);
  }

  const sets = table.map(s => s.mask).filter(mask => (mask & 33) === 33);
  const recovered = table.filter(s => s.rows.every(r => r.next === 73));
  const falseAccepts = recovered.filter(s => s.rows.some(r => r.error !== -4 || r.failure !== 1));
  function compare(before, after) {
    requireRow(before !== after && sets.includes(before) && sets.includes(after),
      'Choose two distinct odd edit sets from 33 to 63 with both library fixes.');
    const {beforePass,afterPass,best,bestPass,left,right,repaired,added} = recoveryComparison(table, before, after);
    const rows = samples.map(({name}, j) => {
      const row = {name};
      for (const [key, mask, checks] of [['before',before,left],['after',after,right],['best',best,repaired]]) {
        const {raw,line} = table[mask].rows[j];
        row[key] = checks[j].report && checks[j].read;
        row[key+'Raw'] = raw[1];
        row[key+'Line'] = line;
        row[key+'CleanRaw'] = raw[0];
        row[key+'CleanLine'] = line - 1;
      }
      return row;
    });
    const lost = rows.filter(r => r.before && !r.after).map(r => r.name);
    const gained = rows.filter(r => !r.before && r.after).map(r => r.name);
    return {before,after,beforePass,afterPass,best,bestPass,lost,gained,
      added:added.map(bit => callers.get(bit)),rows};
  }

  let pairs = 0, trades = 0;
  const ties = [];
  for (const before of sets) for (const after of sets) if (before < after) {
    pairs++;
    const c = compare(before, after);
    if (c.beforePass !== c.afterPass) continue;
    ties.push({before,after});
    if (c.lost.length && c.gained.length) trades++;
  }
  const stats = {pairs,ties:ties.length,trades,sets:table.length,recovered:recovered.length,
    falseAccepts:falseAccepts.length,clean,repeats:runs.length};
  return {target,path:'twins/bench/i2c/recovery/apps.txt',sha256,sets,ties,stats,compare,table};
}
