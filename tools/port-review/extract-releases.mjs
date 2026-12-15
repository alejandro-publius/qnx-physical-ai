// Parse only the CTest transcript format used by the pinned qnx-porter releases.
const header = /^\$ ctest --show-only=json-v1 \(in [^()]+\); every test command runs on \S+ over ssh$/;
const reasons = {
  PASS: /^exit 0$/,
  FAIL: /^exit [1-9][0-9]*$/,
  SKIP: /^disabled or not built$/,
  'N/A': /^needs cmake on the target$/
};

function observations(log, report) {
  if (typeof log !== 'string' || !Array.isArray(report) || !report.length || report.length > 5000)
    throw Error('Expected a CTest log and a nonempty JUnit report.');
  const lines = log.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const summary = lines.pop();
  if (lines.pop() !== '' || !header.test(lines[0])) throw Error('Incomplete CTest transcript.');

  const tests = new Map();
  let passed = 0, runnable = 0, unavailable = 0;
  for (let i = 1; i < lines.length; i++) {
    const match = /^(PASS|FAIL|SKIP|N\/A) +([A-Za-z0-9_.-]+) \(([^()]+)\)$/.exec(lines[i]);
    if (!match || !reasons[match[1]].test(match[3])) throw Error('Invalid CTest result at line ' + (i + 1));
    const [, label, test] = match;
    const name = 'qnx-target::' + test;
    if (tests.has(name)) throw Error('Duplicate CTest name at line ' + (i + 1));
    // Both forms of omission are JUnit skips. Only N/A enters the log's
    // separate count of tests that could not run on the target.
    tests.set(name, [label === 'N/A' ? 'SKIP' : label, i + 1]);
    if (label === 'PASS') passed++;
    if (label === 'PASS' || label === 'FAIL') runnable++;
    if (label === 'N/A') unavailable++;
  }
  const expected = passed + '/' + runnable + ' tests passed on the QNX target' +
    (unavailable ? '; ' + unavailable + ' not runnable there' : '');
  if (summary !== expected) throw Error('CTest summary disagrees with the results.');

  const remaining = new Set(tests.keys());
  for (const {name, status} of report) {
    if (!remaining.delete(name) || tests.get(name)[0] !== status)
      throw Error('JUnit name or outcome does not match a unique CTest result.');
  }
  if (remaining.size) throw Error('CTest result missing from JUnit.');
  return tests;
}

export function releaseTests(logs, reports) {
  if (![logs, reports].every(pair => Array.isArray(pair) && pair.length === 2))
    throw Error('Expected two logs and two JUnit reports.');
  const before = observations(logs[0], reports[0]);
  const after = observations(logs[1], reports[1]);
  const names = new Set([...before.keys(), ...after.keys()]);
  const absent = [null, null];
  return Array.from(names, name => [name, ...(before.get(name) ?? absent), ...(after.get(name) ?? absent)]);
}
