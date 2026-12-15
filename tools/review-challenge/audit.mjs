// Independent of the Hub parser and comparison. Reconstruct the full matrix
// from each shorter boot by source inputs, without using the archive's bin map.
import assert from 'node:assert/strict';

// Each client includes both library edits and at most one caller edit.
// In each compact run the first occurrence is the smallest such set.
const caller = {1:0, 5:0, 6:0, 2:2, 4:4, 7:8, 8:16};
function reconstruct(data, run) {
  const compact = new Map();
  for (const line of run.block.split('\n').filter(s => s.includes(' APP '))) {
    const [set,,mode,,id] = line.split(' ');
    const key = [set,id,mode].join('/');
    assert.ok(!compact.has(key), 'Duplicate compact observation');
    compact.set(key,line);
  }
  assert.equal(compact.size,88);
  const lines = data.apps.split('\n');
  let clean = 0, recovered = 0, falseAccepts = 0;
  const passing = [];
  for (let mask = 0; mask < 64; mask++) {
    const pass = new Set();
    let readCount = 0;
    for (const [i,{id,name}] of data.samples.entries()) {
      const base = mask & (33 | caller[id]);
      const pair = [0,1].map(mode => {
        const line = compact.get([base,id,mode].join('/'));
        assert.ok(line, 'Missing compact client');
        const full = lines[2 + 14 * mask + 2 * i + mode];
        assert.equal(full, line.replace(/^\d+ /,mask+' '), run.name + ' differs for set ' + mask + ', sample ' + id);
        return line.split(' ').slice(6).join(' ');
      });
      assert.equal(pair[0], '0 0 0 0 0 73 0 0 0');
      clean++;
      // This is the premise visible to the reviewer before any decision.
      if ((mask & 33) === 33) assert.match(pair[1], /^9 -4 ([01]) 0 0 73 0 0 \1$/);
      if (/^9 (?:0|-4) [01] 0 0 73 0 0 [01]$/.test(pair[1])) readCount++;
      if (pair[1] === '9 -4 1 0 0 73 0 0 1') pass.add(name);
    }
    if (readCount === 7) {
      recovered++;
      if (pass.size !== 7) falseAccepts++;
    }
    passing.push(pass);
  }
  assert.deepEqual([clean,recovered,falseAccepts], [448,32,31]);
  return passing;
}

export function audit(data, review) {
  assert.equal(data.runs.length,3);
  const [passing,...others] = data.runs.map(run => reconstruct(data,run));
  for (const result of others) assert.deepEqual(result,passing);
  const lines = data.apps.split('\n');
  const sets = Array.from({length:16},(_,i) => 33 + i * 2);
  assert.deepEqual(review.sets,sets);
  const ties = [];
  let pairs = 0, trades = 0;
  for (const a of sets) for (const b of sets) if (a < b) {
    pairs++;
    const equal = passing[a].size === passing[b].size;
    if (equal) {
      ties.push({before:a,after:b});
      if ([...passing[a]].some(name => !passing[b].has(name))) trades++;
    }
    for (const [before,after] of [[a,b],[b,a]]) {
      const left = passing[before], right = passing[after];
      const need = [...left,...right];
      // The intersection is a lower bound on every valid extension.
      // If it is feasible itself, it proves a unique minimum.
      const feasible = sets.filter(n => (n & after) === after && need.every(name => passing[n].has(name)));
      const best = feasible.reduce((acc,n) => acc & n, 63);
      assert.ok(feasible.includes(best), 'No unique least repair');
      const c = review.compare(before,after);
      assert.deepEqual([c.before,c.after,c.best,c.beforePass,c.afterPass,c.bestPass],
        [before,after,best,left.size,right.size,passing[best].size]);
      assert.deepEqual(c.lost,[...left].filter(name => !right.has(name)));
      assert.deepEqual(c.gained,[...right].filter(name => !left.has(name)));
      assert.deepEqual(c.added,data.samples.filter(s => (best ^ after) & caller[s.id]).map(s => s.name));
      assert.equal(c.rows.length,7);
      for (const [i,row] of c.rows.entries()) {
        assert.equal(row.name,data.samples[i].name);
        for (const [key,mask] of Object.entries({before,after,best})) {
          assert.equal(row[key],passing[mask].has(row.name));
          assert.equal(row[key+'Line'],4 + 14 * mask + 2 * i);
          assert.equal(row[key+'CleanLine'],row[key+'Line']-1);
          assert.equal(row[key+'Raw'],lines[row[key+'Line']-1]);
          assert.equal(row[key+'CleanRaw'],lines[row[key+'CleanLine']-1]);
        }
      }
    }
  }
  assert.deepEqual([pairs,ties.length,trades],[120,27,27]);
  assert.deepEqual(review.ties,ties);
  assert.deepEqual(review.stats,{pairs,ties:ties.length,trades,sets:64,recovered:32,falseAccepts:31,clean:448,repeats:3});
  return review.stats;
}
