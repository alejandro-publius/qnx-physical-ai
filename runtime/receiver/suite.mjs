import { readFileSync } from 'node:fs';
import { recordings, sha } from '../replay/record.mjs';
import { display, study } from '../../web/release/model.mjs';
import { evaluate, reduce, guardSource } from '../../web/receiver-model.mjs';
import { zip } from '../../lib/archive.mjs';

export const read = name => readFileSync(new URL(name,import.meta.url),'utf8');
export const labels = [
  ['Reference','Compare the generation first, then the sequence. A later revision can carry a smaller value.'],
  ['Value used as a clock','Ignores a new assignment if the platform number goes down.'],
  ['Old sequence accepted','Treats every different sequence within a generation as a newer one.'],
  ['Zero treated as missing','Discards a legitimate zero instead of updating the display.'],
  ['Generation truncated','Stores the generation in eight bits. Generation 256 wraps to zero.'],
  ['Sequence truncated','Stores an eight-bit sequence. Update 256 looks like update zero.'],
  ['Revision overlap','Reserves ten sequence slots per generation. Sequence 11 collides with a newer generation.']
];

export function makeSuite() {
  const boots = recordings();
  const baseline = study(boots[0].events).sets.map(s => s.rows);
  const alphabet = [[1,1,7],[1,2,8],[1,11,9],[2,1,10],[2,2,0],[2,2,12],
    [1,1,5],[256,1,3],[1,256,4],[999,999,99],[1,999,31],[999,1,1]];
  const all = [...baseline];
  let previous = [[]];
  for (let len=1; len<=3; len++) {
    previous = previous.flatMap(prefix => alphabet.map(row => [...prefix,row]));
    all.push(...previous);
  }
  const cases = all.map(rows => {
    const expected = display(rows);
    return rows.map((row,i) => [...row, expected[i]]);
  });
  return {id:sha(JSON.stringify(cases)),original:baseline.length,alphabet,cases,
    replies:cases.reduce((n,rows)=>n+rows.length,0)};
}

export function code(suite) {
  const rows = suite.cases.flat().map(row=>'  {'+row.join(',')+'},').join('\n');
  return `/* Generated from QNX Hub receiver inputs and reference replies. */
#define SUITE "${suite.id}"
static const unsigned char lengths[] = {
${Array.from({length:Math.ceil(suite.cases.length/50)},(_,i)=>suite.cases.slice(i*50,i*50+50).map(s=>s.length).join(',')).join(',\n')}
};
static const struct event { unsigned generation, sequence, value, expected; } events[] = {
${rows}
};
`;
}

export function inspect(suite, results) {
  if (results.length !== labels.length || results.some(r => r.target !== 'host')) throw Error('Incomplete host run.');
  const runs = results.map(r=>evaluate(suite,r));
  if (runs[0].failures.length) throw Error('The reference disagrees with the oracle.');
  const station = JSON.parse(read('station.json'));
  const sources = ['platform.c','transport.h'].map(name=>sha(read('../replay/'+name)));
  if (JSON.stringify(station.sources)!==JSON.stringify(sources) || station.results.length!==2 ||
      station.results.some(r=>r.target!=='host')) throw Error('Repeat the station comparison.');
  const [original,fixed]=station.results.map(r=>evaluate(suite,r));
  if (fixed.failures.length) throw Error('The station fix disagrees with the oracle.');
  // A cover for only the synthetic faults can miss the actual legacy station bug.
  const plan = reduce(suite,[...runs.slice(1),original]);
  return {runs,plan,stationResults:station.results};
}

export function sample(suite) {
  const recording = JSON.parse(read('host.json'));
  if (recording.adapter !== sha(read('adapter.c')) || recording.runner !== sha(read('runner.c')))
    throw Error('Receiver C sources changed. Repeat the study.');
  const {plan,stationResults} = inspect(suite,recording.results);
  return {suite,labels,results:recording.results,stationResults,plan};
}

export function kitFiles(suite,plan) {
  const files = {'runner.c':read('runner.c'),'adapter.c':read('adapter.c'),'cases.h':code(suite),
    'regression.c':guardSource(suite,plan.ids),'README.md':read('README.md'),'LICENSE':read('../../LICENSE')};
  files.SHA256SUMS = Object.keys(files).sort().map(k=>sha(files[k])+'  '+k+'\n').join('');
  return files;
}
export function receiverKit() {
  const suite=makeSuite();
  return zip(kitFiles(suite,sample(suite).plan));
}
