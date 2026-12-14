// Pure browser/CLI comparison. No revision or timing claims are inferred from replies.
export function evaluate(suite, result) {
  if (!result || Object.keys(result).sort().join(',') !== 'answers,suite,target' ||
      result.suite !== suite.id || !['host','qnx8-x86_64','qnx8-aarch64le'].includes(result.target) ||
      typeof result.answers !== 'string' || result.answers.length !== suite.replies * 2 ||
      !/^[0-9]+$/.test(result.answers)) throw Error('Select an intact result.json from this full receiver kit.');
  const failures = [];
  let offset = 0, hidden = 0, original = 0;
  for (const [index, rows] of suite.cases.entries()) {
    const answers = rows.map(() => {
      const value = Number(result.answers.slice(offset,offset+2));
      offset += 2;
      return value;
    });
    const first = rows.findIndex((row, i) => row[3] !== answers[i]);
    if (first < 0) continue;
    if (index < suite.original) original++;
    if (rows.at(-1)[3] === answers.at(-1)) hidden++;
    failures.push({ index, first, answers });
  }
  failures.sort((a,b) => suite.cases[a.index].length - suite.cases[b.index].length || a.index - b.index);
  return { failures, original, extra:failures.length - original, hidden };
}

// Exact set cover for the built-in faults. Minimize cases first, then message count.
export function reduce(suite, runs) {
  if (!runs.length || runs.length > 10) throw Error('Expected 1–10 example policies.');
  const masks = new Map();
  runs.forEach((run,i) => {
    for (const {index} of run.failures) masks.set(index,(masks.get(index) || 0) | (1<<i));
  });
  const best = new Map([[0, {ids:[],size:0}]]);
  for (const [id,mask] of masks) {
    for (const [seen,plan] of [...best]) {
      const next = seen | mask;
      if (seen === next) continue;
      const old = best.get(next);
      const size = plan.size + suite.cases[id].length;
      if (!old || old.ids.length > plan.ids.length + 1 ||
        (old.ids.length === plan.ids.length + 1 && size < old.size))
        best.set(next,{ids:[...plan.ids,id],size});
    }
  }
  const plan = best.get((1<<runs.length)-1);
  if (!plan) throw Error('At least one example fault was not caught.');
  return plan;
}

// Generate a tiny C file that links with the very same adapter, independent of Hub.
export function guardSource(suite, ids) {
  const lines = ['/* QNX Hub · regression from suite ' + suite.id + ' */',
    '#include <stdio.h>', 'extern void hub_reset(void);',
    'extern unsigned hub_receive(unsigned, unsigned, unsigned);',
    'int main(void) {', '  unsigned errors = 0, got;'];
  for (const id of ids) {
    lines.push('  hub_reset();');
    suite.cases[id].forEach(([generation,sequence,value,expected],i) => {
      lines.push(`  got = hub_receive(${generation}, ${sequence}, ${value});`,
        `  if (got != ${expected}) { fprintf(stderr,"Case ${id+1}, message ${i+1}: expected ${expected}, got %u\\n",got); errors++; }`);
    });
  }
  return [...lines, '  return errors ? 1 : 0;', '}', ''].join('\n');
}
