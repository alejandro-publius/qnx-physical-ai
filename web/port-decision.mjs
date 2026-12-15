// Independent projects are observational peers. Only a local before/after
// pair has a direction. Absence is never encoded as a successful result.
const statuses = new Set(['PASS','FAIL','ERROR','SKIP','TIMEOUT']);
export function kind(left,right) {
  if (!left || !right) return 'unpaired';
  if (left === 'PASS') return right === 'PASS' ? 'both' : 'conflict';
  return right === 'PASS' ? 'conflict' : 'neither';
}
export function summarize(rows) {
  const counts = {both:0, neither:0, conflict:0, unpaired:0};
  for (const {left,right} of rows) counts[kind(left,right)]++;
  return {...counts, shared:rows.length - counts.unpaired};
}
export function runs(before, after, boundaries = new Map()) {
  function indexed(cases) {
    if (!Array.isArray(cases) || !cases.length || cases.length > 5000) throw Error('Choose a report with 1 to 5,000 results.');
    const map = new Map();
    for (const {name,status,classBoundary} of cases) {
      if (typeof name !== 'string' || !name.trim() || name.length > 240 || map.has(name) || !statuses.has(status))
        throw Error('Expected a unique name and a known outcome for every test.');
      const split = classBoundary ?? name.indexOf('::');
      if (boundaries.has(name) && boundaries.get(name) !== split)
        throw Error('Two different class and test names have the same label. Keep the naming scheme consistent across reports.');
      boundaries.set(name,split);
      map.set(name,status);
    }
    return map;
  }
  const l = indexed(before), r = indexed(after);
  const rows = Array.from(new Set([...l.keys(),...r.keys()]), name => {
    const left = l.get(name) ?? null, right = r.get(name) ?? null;
    const change = !left ? 'Added' : !right ? 'Missing' : left === right ? 'Unchanged'
      : left === 'PASS' ? 'Lost pass' : right === 'PASS' ? 'New pass' : 'Changed';
    return {name,left,right,change};
  });
  const total = (side, status) => rows.filter(row=>row[side] === status).length;
  const missing = total('right', null), added = total('left', null);
  const beforePass = total('left','PASS'), afterPass = total('right','PASS');
  const summary = summarize(rows);
  // A lost or gained pass requires two observations of the same test.
  const losses = rows.filter(row=>row.left === 'PASS' && row.right && row.right !== 'PASS');
  const lost = losses.length, gained = summary.conflict - lost;
  const outcomes = {FAIL:'failed', SKIP:'skipped', ERROR:'with errors', TIMEOUT:'timed out'};
  const detail = Object.entries(outcomes).flatMap(([status,label])=>{
    const count = losses.filter(row=>row.right === status).length;
    return count ? [count+' '+label] : [];
  });
  // A different set of tests can never establish that every earlier pass held.
  const verdict = !summary.shared ? 'No matching test names'
    : lost ? 'Previously passing tests · '+detail.join(', ')
    : missing || added ? 'The test list changed'
    : afterPass === r.size ? 'All named tests now pass'
    : !beforePass ? 'No earlier passes to check'
    : 'Earlier passes held, but some tests did not pass';
  return {rows, verdict, ...summary, beforePass, afterPass,
    before:l.size, after:r.size, lost, gained, missing, added};
}
export function recorded(data) {
  return data.libraries.flatMap(({name:library,version,run,tests}) =>
    tests.map(([name,left,ln,right,rn])=>({name,library,version,run,left,ln,right,rn})));
}

export function source(data,key,path,line=0) {
  const {repo,ref} = data.sources[key];
  return 'https://github.com/'+repo+'/blob/'+ref+'/'+path+(line ? '#L'+line : '');
}
export const paths = row => ({
  porter:'ports/'+row.library+'/logs/tests.log',
  pilot:'results/serial_x86_64_'+row.run+'.log'
});

const checks = {
  'test_json_patch': 'Keep the input files fixed. Compare the original diagnostic print with the null-safe version. Capture the child exit, stderr and output diff separately from the test wrapper.',
  'nng.platform.resolver_test':'Match the resolver configuration and record the failed subtests with their address families.',
  'nng.sp.reconnect_stress_test':'Fix the reconnect interval and timeout. Record the last connection state before the cutoff.',
  'nng.sp.transport.udp.udp_tran_test':'Match interfaces and record the failing UDP assertion and socket error.',
  'nng.supplemental.websocket_test':'Keep fragmentation settings fixed. Record the last completed case and the timeout.',
  'nng.inproc_lat':'Hold the workload and cutoff fixed. Check whether the benchmark completes before comparing latency.',
  'psa_crypto.pbkdf2-suite':'Use the same vectors and timeout. Record completion separately from any assertion failure.',
  'x509write-suite':'Hash the reference files, preserve line endings and locate the first differing output byte.',
  'check_eventloop_tcp':'Record localhost addresses, the number of listening sockets and accepted connections.',
  'check_pubsub_udp_unicast':'Preserve loopback configuration. Log the published and received value and timing.',
  'check_client_subscriptions':'Keep the timeout fixed. Capture the last completed subscription and socket status.'
};
// The build checks the complete observation digest. At export, bind the selected
// values to those observations and the reviewed repositories before making links.
function selected(data,rows) {
  const {porter,pilot} = data.sources;
  if (data.schema !== 1 || data.target !== 'x86_64' ||
      porter.repo !== 'thegoodengineers/qnx-porter' || porter.ref !== '8e3ba5784faf392b9f3e978c79a5d07512dad7fb' ||
      pilot.repo !== 'HyunsikParker/portpilot' || pilot.ref !== '9cd300a15c7e2624b55af4748982378f6f360bc9')
    throw Error('Expected the reviewed source revisions and target.');
  const key = row => JSON.stringify([row.library,row.name]);
  const available = new Map();
  for (const row of recorded(data)) {
    const id = key(row);
    if (available.has(id)) throw Error('Duplicate recorded test.');
    available.set(id,row);
  }
  return rows.map(row=>{
    const id = key(row), match = available.get(id);
    if (!match || !Object.keys(match).every(field=>match[field] === row[field]))
      throw Error('Select each recorded test once, with its original results.');
    available.delete(id);
    return match;
  });
}

export function rerun(data,row) {
  return task(data,selected(data,[row])[0]);
}

function task(data,row) {
  if (kind(row.left,row.right) !== 'conflict' || !Object.hasOwn(checks,row.name))
    throw Error('Select a recorded conflict.');
  const file = paths(row);
  for (const [key,line] of [['porter',row.ln],['pilot',row.rn]]) {
    const hash = data.files[key+'/'+file[key]];
    if (!Number.isSafeInteger(line) || line < 1 || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash))
      throw Error('Missing or invalid log evidence.');
  }
  return {
    library:row.library,releaseTag:row.version,program:row.name,architecture:data.target,
    observations:['porter','pilot'].map((key,i)=>({
      project:data.sources[key].repo, revision:data.sources[key].ref,
      status:i?row.right:row.left, log:source(data,key,file[key],i?row.rn:row.ln),
      logSHA256:data.files[key+'/'+file[key]]
    })),
    comparison: 'Published observations only. A shared tag does not establish matching binaries.',
    recipes:[source(data,'porter','ports/'+row.library+'/report.json'),source(data,'pilot','ports/'+row.library+'/recipe.json')],
    ...(row.library === 'json-c' ? {testPatch:source(data,'porter','ports/json-c/qnx.patch')} : {}),
    control: row.library === 'nng' ? 'Record the polling backend and shutdown changes. Change one setting at a time.' :
      row.library === 'json-c' ? 'One project guarded three printf arguments in the test. The other recipe lists no patch. The failure alone does not identify the cause.' :
      'Match the harness, fixtures and cutoff before isolating a change.',
    check:checks[row.name]
  };
}
export function requestPlan(data,rows) {
  const tasks = selected(data,rows).filter(row=>kind(row.left,row.right)==='conflict').map(row=>task(data,row));
  if (!tasks.length) throw Error('No conflicts selected.');
  return {format:'qnx-hub/retest-request/1', state:'prepared',
    purpose:'Recheck only the listed differences. Keep both original observations.',
    holdFixed:['Upstream source commit','SDK and compiler flags','Guest image and architecture','Fixture hashes','Harness and timeout'],
    returnWith:['Exact source, patch and binary hashes','Target version and image identifier','Per-test exit, stdout and stderr','Raw run log and run date'],
    tasks};
}
