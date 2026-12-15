// Local, advisory results only. Never return suite metadata, diagnostics, or XML.
const byteLimit = 2 * 1024 * 1024;
const markers = new Map([['failure', 'FAIL'], ['error', 'ERROR'], ['skipped', 'SKIP']]);
const junitStatuses = new Map([
  ['pass', 'PASS'], ['passed', 'PASS'], ['fail', 'FAIL'], ['failed', 'FAIL'],
  ['error', 'ERROR'], ['skip', 'SKIP'], ['skipped', 'SKIP'], ['notrun', 'SKIP'],
  ['disabled', 'DISABLED'], ['suppressed', 'DISABLED'],
]);
// Ignore common metadata. Unknown result fields must never become implicit passes.
const metadataKeys = ['name', 'id', 'time', 'timestamp', 'hostname', 'package', 'file', 'line',
  'url', 'assertions', 'description', 'version', 'classname'];
const suiteKeys = new Set([...metadataKeys, 'tests', 'failures', 'errors', 'skipped', 'disabled', 'passed']);
const caseKeys = new Set([...metadataKeys, 'status', 'result', 'class', 'type_param', 'value_param']);

function check(valid, reason = 'Expected a complete, unnamespaced JUnit XML report.') {
  if (!valid) throw Error(reason);
}

function attributes(node, allowed) {
  for (const { name } of node.attributes) {
    check(allowed.has(name), 'Unsupported JUnit attribute. Choose a standard CTest or JUnit report.');
  }
}

function identity(test) {
  const name = test.getAttribute('name')?.trim();
  const group = test.getAttribute('classname')?.trim() || test.getAttribute('class')?.trim();
  check(!(test.hasAttribute('classname') && test.hasAttribute('class')), 'A test has ambiguous class names.');
  check(name, 'Each test needs a name.');
  // CTest repeats the name as its classname. Other runners can reuse a name across classes.
  const id = group && group !== name ? group + '::' + name : name;
  check(id.length <= 240, 'Test identities must fit in 240 characters.');
  check(!/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ufffd]/u.test(id) &&
    !/\\|(?:^|[\s:=([{"'])(?:[a-z]:|~|\.{1,2})?\/\S/i.test(id),
    'Remove paths and control characters from test names and classes.');
  // A literal C++ name such as A::x and class A / test x display alike.
  // Preserve the true boundary whenever it differs from the first separator.
  const split = group && group !== name ? group.length : -1;
  return split === id.indexOf('::') ? {name:id} : {name:id,classBoundary:split};
}

// Restrict the structure so a result hidden inside an unknown wrapper cannot
// turn into an implicit pass. Only leaf elements may contain arbitrary text.
function* children(element) {
  for (let child = element.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 1) {
      check(!child.namespaceURI);
      yield child;
    } else {
      check(child.nodeType === 8 || (child.nodeType === 3 && !child.data.trim()));
    }
  }
}

function metadata(element) {
  if (element.tagName === 'properties') {
    for (const item of children(element)) check(item.tagName === 'property' && !item.firstElementChild);
  } else {
    check(['system-out', 'system-err'].includes(element.tagName) && !element.firstElementChild);
  }
}

function outcome(test) {
  let result;
  const conflict = 'A test has conflicting or unknown outcomes.';
  for (const child of children(test)) {
    if (markers.has(child.tagName)) {
      check(!result && !child.firstElementChild, conflict);
      result = markers.get(child.tagName);
    } else metadata(child);
  }
  // "run" and "completed" describe execution. Failure/error children still count.
  const flags = ['result', 'status'].filter(key => test.hasAttribute(key))
    .map(key => test.getAttribute(key).trim().toLowerCase());
  check(!flags.some(flag => ['run', 'completed'].includes(flag)) ||
    !flags.some(flag => ['notrun', 'suppressed', 'disabled'].includes(flag)), conflict);
  for (const flag of flags) {
    if (flag === 'run' || flag === 'completed') continue;
    if (flag === 'notrun' && result === 'DISABLED') continue;
    const status = junitStatuses.get(flag);
    check(status && (!result || result === status), conflict);
    result = status;
  }
  return result || 'PASS';
}

export function readJUnit(text, Parser = DOMParser) {
  check(typeof text === 'string' && text.length, 'Choose a nonempty JUnit XML report.');
  check(text.length <= byteLimit && new TextEncoder().encode(text).length <= byteLimit,
    'JUnit reports must be at most 2 MiB.');
  // Reject DTDs and processing instructions before giving input to an XML parser.
  check(!/<!\s*(?:DOCTYPE|ENTITY)\b|<\?(?!xml\s)/i.test(text),
    'Remove DTDs, entity declarations and processing instructions.');
  let root;
  try {
    root = new Parser().parseFromString(text, 'application/xml').documentElement;
  } catch {
    throw Error('Could not parse the JUnit XML report.');
  }
  check(root && !root.namespaceURI && ['testsuite', 'testsuites'].includes(root.tagName));
  const names = new Set(), rows = [];
  function suite(node, depth) {
    check(depth <= 64, 'Too many nested test suites.');
    attributes(node, suiteKeys);
    const counts = {PASS: 0, FAIL: 0, ERROR: 0, SKIP: 0, DISABLED: 0};
    const start = rows.length;
    for (const child of children(node)) {
      if (child.tagName === 'testsuite') {
        const nested = suite(child, depth + 1);
        for (const key of Object.keys(counts)) counts[key] += nested[key];
      } else if (child.tagName === 'testcase') {
        check(node.tagName === 'testsuite');
        check(rows.length < 5000, 'Choose a report with at most 5,000 tests.');
        attributes(child, caseKeys);
        const key = identity(child), name = key.name, status = outcome(child);
        check(!names.has(name), 'Duplicate test identity. Include distinct class and test names.');
        names.add(name);
        counts[status]++;
        rows.push({ ...key, status: status === 'DISABLED' ? 'SKIP' : status });
      } else metadata(child);
    }
    // CTest reports disabled and skipped separately, even though both display as SKIP.
    const totals = { tests: rows.length - start, failures: counts.FAIL, errors: counts.ERROR,
      skipped: counts.SKIP, disabled: counts.DISABLED, passed: counts.PASS };
    for (const [key, total] of Object.entries(totals)) {
      const value = node.getAttribute(key);
      if (value !== null) check(/^[0-9]+$/.test(value) && Number(value) === total,
        'JUnit counters must be whole numbers matching the test cases in each suite.');
    }
    return counts;
  }
  suite(root, 1);
  check(rows.length, 'The report contains no test cases.');
  return rows;
}
