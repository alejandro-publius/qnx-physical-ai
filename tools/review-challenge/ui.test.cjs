// Optional DOM tests for the standalone page. Run with jsdom@24 available.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
try {
  require.resolve('jsdom');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  test.skip('Review challenge DOM tests require optional jsdom@24');
  return;
}
const {JSDOM, VirtualConsole} = require('jsdom');

const read = path => readFileSync(join(__dirname, '../..', path), 'utf8');
const page = read('QNX-Hub-Challenge.html');
const log = read('twins/bench/i2c/recovery/apps.txt').split('\n');

function open(t, hash = '') {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(page, {url:'file:///QNX-Hub-Challenge.html'+hash, runScripts:'dangerously', virtualConsole});
  t.after(() => {
    dom.window.close();
    assert.deepEqual(errors, []);
  });
  const doc = dom.window.document;
  dom.window.TextEncoder = TextEncoder;
  dom.window.Blob = Blob;
  const get = id => doc.getElementById(id);
  const all = selector => [...doc.querySelectorAll(selector)];
  function choose(value) {
    get('pair').value = value;
    get('pair').dispatchEvent(new dom.window.Event('change'));
  }
  function selectFile(file) {
    // jsdom lacks the native file picker. Dispatch its normal change event.
    const input = get('returnedKit');
    Object.defineProperty(input, 'files', {configurable:true, value:file ? [file] : []});
    input.dispatchEvent(new dom.window.Event('change'));
    delete input.files;
  }
  async function verify(file) {
    selectFile(file);
    const status = get('verifyStatus');
    if (status.textContent.startsWith('Comparing')) await new Promise(resolve => {
      const observer = new dom.window.MutationObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(status, {childList:true});
    });
    return status.textContent;
  }
  return {doc, get, all, choose, selectFile, verify};
}

let fixture;
async function kit(before, after) {
  const {makeKit, kitSource} = await import('./kit.mjs');
  if (!fixture) {
    const {createReview} = await import('./engine.mjs');
    const {readEvidence} = await import('./evidence.mjs');
    fixture = {review:createReview(readEvidence()), source:kitSource()};
  }
  return makeKit(fixture.review, fixture.source, {before, after}).blob;
}

test('offline review starts with neutral exit codes and no finding', t => {
  const {get, all} = open(t);
  assert.equal(get('challenge').hidden, false);
  assert.equal(get('findings').hidden, true);
  assert.equal(get('best').hidden, true);
  assert.equal(get('verify').closest('[hidden]'), get('findings'));
  assert.equal(get('verifyStatus').textContent, '');
  assert.equal(get('pair').value, '35-61');
  assert.deepEqual(all('#pair option').slice(0,2).map(option => option.value), ['35-61','35-37']);
  assert.match(get('lead').textContent, /4\/7 to 6\/7/);
  assert.match(get('instructions').textContent, /exit 0\s*Falsely signals success/);
  assert.equal(all('input[type=checkbox]').length, 7);
  assert.equal(all('input:checked, .lost, .gained, [src], link[rel=stylesheet]').length, 0);
  assert.equal(all('tbody label')[3].textContent, 'LCD 1602');
  assert.equal(get('submit').textContent, 'Check my review');
  assert.equal(all('#lines code').length, 28);
  assert.match(get('target').textContent, /QNX 8\.0\.0 x86_64/);
});

test('the alternate tie reveals the regression and keeps a partial repair blocked', t => {
  const {doc, get, all} = open(t, '#35-37');
  get('submit').click();
  assert.equal(doc.activeElement, get('title'));
  assert.match(get('title').textContent, /one regression/);
  assert.equal(get('choice').textContent, 'You flagged no programs.');
  assert.equal(get('findings').hidden, false);
  assert.equal(get('instructions').hidden, true);
  assert.match(get('changes').textContent, /LCD 1602 stopped reporting/);
  assert.match(get('changes').textContent, /BH1750 light sensor now reports/);
  assert.match(get('repair').textContent, /Set 39 .*5\/7/);
  assert.match(get('commands').textContent, /replay\.mjs 37 39/);
  assert.match(get('audit').textContent, /27 tied/);
  const links = all('#findings a');
  assert.deepEqual(links.map(a => a.hash), ['#L500','#L528','#L502','#L530','#L556','#L558']);
  for (const link of links) {
    get('log').open = false;
    link.click();
    const id = link.hash.slice(1);
    const recorded = log[Number(id.slice(1)) - 1];
    assert.equal(get('log').open, true);
    assert.equal(doc.activeElement, get(id));
    assert.equal(get(id).lastChild.textContent, recorded);
    assert.equal(link.textContent, 'exit ' + recorded.at(-1) + ' · ' + id);
  }
  get('next').click();
  assert.equal(get('pair').value, '37-39');
  assert.equal(get('log').open, false);
  assert.equal(get('best').hidden, true);
  assert.equal(get('submit').textContent, 'Check my review');
  get('submit').click();
  assert.match(get('choice').textContent, /matches/);
  assert.equal(get('verdict').textContent, 'No regressions · 2 failures remain');
  assert.match(get('kitStatus').textContent, /Set 39 patch blocked .*5\/7/);
  assert.match(get('reason').textContent, /SHT3x sensor and PCA9685 controller/);
  get('next').click();
  assert.equal(get('pair').value, '39-63');
  assert.equal(get('findings').hidden, true);
  get('submit').click();
  assert.match(get('repair').textContent, /7\/7/);
  assert.deepEqual(all('#changes a').map(a => a.hash), ['#L560','#L896','#L562','#L898']);
});

test('the default review loses the LCD and the set 63 repair has its own verifiable link', async t => {
  const {get, all, doc, verify} = open(t);
  assert.equal(get('pair').value, '35-61');
  assert.equal(get('findings').hidden, true);
  assert.equal(all('input:checked').length, 0);
  assert.match(get('lead').textContent, /4\/7 to 6\/7/);
  all('tbody input')[3].click();
  get('submit').click();
  assert.equal(get('verdict').textContent, 'Request changes');
  assert.match(get('choice').textContent, /matches/);
  assert.match(get('changes').textContent, /LCD 1602 stopped reporting/);
  assert.match(get('repair').textContent, /Set 63 .*7\/7/);
  const initial = await kit(35,61);
  assert.match(await verify(initial), /Exact ZIP match for 35 → 61.*Set 63 patch passes .*7\/7/);
  all('#changes a')[0].click();
  get('back').click();
  assert.equal(doc.activeElement, get('title'));
  assert.equal(doc.location.hash, '#35-61');
  get('next').click();
  assert.equal(get('pair').value, '61-63');
  assert.equal(doc.location.hash, '#61-63');
  get('submit').click();
  assert.deepEqual(all('#changes a').map(a => a.hash), ['#L864','#L892']);
  const recipient = open(t, doc.location.hash);
  assert.equal(recipient.get('pair').value, '61-63');
  assert.equal(recipient.get('findings').hidden, true);
  recipient.get('submit').click();
  assert.match(await recipient.verify(initial), /ZIP mismatch/);
  assert.match(await recipient.verify(await kit(61,63)), /Exact ZIP match for 61 → 63/);
});

test('changing the pair keeps the file link current without leaking a verdict', async t => {
  const {doc, get, choose} = open(t, '?tool=challenge#35-61');
  const win = doc.defaultView;
  win.history.replaceState = () => { throw Error('Unavailable for this local file'); };
  const changed = () => new Promise(resolve => win.addEventListener('hashchange', resolve, {once:true}));
  const picked = changed();
  choose('35-37');
  get('submit').click();
  await picked;
  assert.equal(doc.location.search, '?tool=challenge');
  assert.equal(doc.location.hash, '#35-37');
  assert.equal(get('findings').hidden, false);
  const jumped = changed();
  doc.location.hash = '#37-39';
  await jumped;
  assert.equal(get('pair').value, '37-39');
  assert.equal(get('findings').hidden, true);
  assert.equal(get('kitStatus').textContent, '');
});

test('direct links to both guest comparisons with set 63 start blind', t => {
  for (const pair of ['35-63', '61-63']) {
    const {get, all} = open(t, '#'+pair);
    assert.equal(get('pair').value, pair);
    assert.equal(get('findings').hidden, true);
    assert.equal(all('input:checked').length, 0);
    get('submit').click();
    assert.match(get('repair').textContent, /7\/7/);
    assert.equal(get('verdict').textContent, 'All seven programs pass');
  }
});

test('unlisted or malformed links start the default blind review', t => {
  for (const hash of ['#61-35', '#35-35', '#35-61-extra', '#L864']) {
    const {get} = open(t, hash);
    assert.equal(get('pair').value, '35-61');
    assert.equal(get('findings').hidden, true);
  }
});

test('returned ZIP matches offline, but only the complete repair passes all seven', async t => {
  const {get, all, verify, doc} = open(t, '#35-37');
  const partial = await kit(35,37);
  get('submit').click();
  get('verify').open = true;
  assert.match(get('expectedKit').textContent, /35 → 37 .*4d3db29/);
  assert.match(await verify(new File([partial], 'renamed.zip')), /Exact ZIP match for 35 → 37.*Set 39 patch blocked .*5\/7/);
  assert.deepEqual(all('#verifyStatus a').map(a => a.hash), ['#L560','#L562']);
  all('#verifyStatus a')[0].click();
  assert.equal(doc.activeElement, get('L560'));
  get('next').click();
  assert.equal(get('verify').open, false);
  assert.equal(get('verifyStatus').textContent, '');
  get('submit').click();
  // Same repair and base, different comparison.
  assert.match(await verify(partial), /ZIP mismatch/);
  get('next').click();
  get('submit').click();
  assert.match(await verify(await kit(39,63)), /Exact ZIP match for 39 → 63.*Set 63 patch passes .*7\/7/);
});

test('returned files fail closed on edits, wrong lengths and read errors', async t => {
  const {get, verify} = open(t, '#35-37');
  get('submit').click();
  const data = Buffer.from(await (await kit(35,37)).arrayBuffer());
  const badBase = data.indexOf('4d3db29046f3a732508f976bcb94970326838aba');
  assert.ok(badBase >= 0);
  data[badBase] ^= 1;
  assert.match(await verify(new File([data], 'QNX-Review-35-37.zip')), /ZIP mismatch/);
  let read = false;
  assert.match(await verify({size:data.length + 1, arrayBuffer() { read = true; }}), /ZIP mismatch/);
  assert.equal(read, false);
  assert.match(await verify({size:data.length, arrayBuffer:async () => new ArrayBuffer(0)}), /ZIP mismatch/);
  assert.match(await verify({size:data.length, arrayBuffer:async () => {throw Error();}}), /Could not check/);
  assert.equal(await verify(null), '');
});

test('a delayed file read cannot replace a newer file result or a new pair', async t => {
  const {get, choose, selectFile, verify} = open(t, '#35-37');
  const data = await (await kit(35,37)).arrayBuffer();
  get('submit').click();
  for (const switchPair of [false, true]) {
    const slow = Promise.withResolvers();
    selectFile({size:data.byteLength, arrayBuffer:() => slow.promise});
    assert.match(get('verifyStatus').textContent, /Comparing/);
    if (switchPair) choose('39-63');
    else assert.match(await verify(new Blob()), /ZIP mismatch/);
    const latest = get('verifyStatus').textContent;
    slow.resolve(data);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(get('verifyStatus').textContent, latest);
  }
});

test('wrong selections stay distinguishable from the recorded changes', t => {
  const {get, all, choose} = open(t);
  all('label input')[0].click();
  assert.equal(get('submit').textContent, 'Check my review (1 flagged)');
  get('review').requestSubmit();
  assert.equal(get('choice').textContent, 'You flagged 10K potentiometer.');
  assert.match(all('.lost th')[0].textContent, /LCD 1602/);
  choose('35-45');
  assert.equal(get('submit').textContent, 'Check my review');
  assert.equal(all('input:checked').length, 0);
  assert.equal(get('findings').hidden, true);
});

test('every offered pair matches the named guest exits, including all 27 ties', t => {
  const {get, all, choose} = open(t);
  const options = all('#pair option');
  let ties = 0, doubles = 0, improvingLosses = 0;
  for (const {value} of options) {
    choose(value);
    const [a,b] = value.split('-').map(Number);
    const exits = set => Array.from({length:7}, (_,i) => Number(log[3 + 14*set + 2*i].at(-1)));
    const left = exits(a), right = exits(b);
    const losses = left.filter((pass, i) => pass && !right[i]).length;
    const failures = right.filter(pass => !pass).length;
    assert.equal(get('submit').textContent, 'Check my review');
    assert.equal(get('pair').ownerDocument.location.hash, '#' + value);
    const delta = right.filter(Boolean).length - left.filter(Boolean).length;
    if (delta === 0) ties++;
    if (losses === 2) doubles++;
    if (delta > 0 && losses) improvingLosses++;
    for (const [i,row] of all('#samples tr').entries()) {
      assert.deepEqual([...row.cells].slice(1).map(c => c.textContent), ['exit ' + left[i], 'exit ' + right[i]]);
      if (left[i] && !right[i]) row.querySelector('label').click();
    }
    get('submit').click();
    assert.match(get('choice').textContent, /matches/, value);
    assert.equal(get('verdict').textContent, losses ? 'Request changes' : failures
      ? 'No regressions · ' + failures + (failures === 1 ? ' failure remains' : ' failures remain')
      : 'All seven programs pass', value);
    assert.match(get('kitStatus').textContent, (a | b) === 63 ? /patch passes/ : /patch blocked/);
    assert.equal(all('.lost').length, losses);
    assert.equal(get('best').hidden, !losses);
    for (const line of all('#lines code')) {
      assert.equal(line.lastChild.textContent, log[Number(line.id.slice(1)) - 1]);
    }
    if (losses) {
      get('next').click();
      assert.equal(get('pair').value, b + '-' + (a | b));
      assert.equal(all('input:checked').length, 0);
    }
  }
  assert.equal(ties, 27);
  assert.ok(doubles > 0 && improvingLosses > 0);
});

test('downloaded comparison rechecks offline and a partial repair still blocks strict review', async t => {
  const {mkdtempSync,rmSync,writeFileSync,mkdirSync} = require('node:fs');
  const {tmpdir} = require('node:os');
  const {spawnSync} = require('node:child_process');
  const base = mkdtempSync(join(tmpdir(),'hub review export '));
  t.after(() => rmSync(base, {recursive:true,force:true}));
  const {get,doc,choose} = open(t, '#35-37');
  const win = doc.defaultView;
  // jsdom does not implement object URLs or navigation. Capture the file, not the action.
  let saved, filename;
  win.URL.createObjectURL = blob => { saved = blob; return 'blob:local'; };
  win.URL.revokeObjectURL = () => {};
  win.HTMLAnchorElement.prototype.click = function () { filename = this.download; };
  const invoke = (cwd, ...args) => spawnSync(process.execPath,args,{cwd,encoding:'utf8',timeout:30000});
  const verify = (...args) => invoke(__dirname,'replay.mjs',...args);
  get('download').click();
  assert.equal(saved,undefined);
  get('submit').click();
  assert.match(get('kitStatus').textContent,/5\/7/);
  get('download').click();
  assert.match(get('kitStatus').textContent,/node recheck\.mjs/);
  assert.match(get('kitStatus').textContent,/Set 39 patch blocked .*5\/7/);
  assert.ok(get('kitStatus').textContent.includes(filename));
  assert.equal(filename,'QNX-Review-35-37.zip');
  const bytes = Buffer.from(await saved.arrayBuffer());
  const archive = join(base,filename);
  writeFileSync(archive,bytes);
  const check = verify('35','37','--verify-kit',archive);
  assert.equal(check.status,0,check.stderr);
  assert.match(check.stdout,/Verified whole ZIP/);
  assert.equal(verify('37','35','--verify-kit',archive).status,2);
  const kit = join(base,'second copy');
  mkdirSync(kit);
  const unzip = spawnSync('unzip',['-q',archive,'-d',kit],{encoding:'utf8'});
  assert.equal(unzip.status,0,unzip.stderr);
  const result = invoke(kit,'recheck.mjs');
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/set 39 · 5\/7/);
  assert.match(result.stdout,/Remaining failures · SHT3x sensor, PCA9685 controller/);
  const gate = (...args) => invoke(kit,'scripts/review-patch.mjs',...args,'--brief','--strict');
  const partial = gate('preserve.patch');
  assert.equal(partial.status,1,partial.stderr);
  assert.match(partial.stdout,/BLOCK/);
  const extend = invoke(kit,'recovery/pairs.mjs','39','63','complete');
  assert.equal(extend.status,0,extend.stderr);
  const final = gate('complete/preserve.patch','--base','preserve.patch');
  assert.equal(final.status,0,final.stderr);
  assert.match(final.stdout,/PASS/);
  const note = join(kit,'Review.md');
  writeFileSync(note,readFileSync(note,'utf8').replace('5/7','7/7'));
  assert.equal(invoke(kit,'recheck.mjs').status,2);
  const bad = Buffer.from(bytes);
  bad[Math.floor(bytes.length/2)] ^= 1;
  writeFileSync(archive,bad);
  assert.equal(verify('35','37','--verify-kit',archive).status,2);
  choose('39-63');
  assert.equal(get('kitStatus').textContent,'');
  get('submit').click();
  get('download').click();
  assert.equal(filename,'QNX-Review-39-63.zip');
  assert.notDeepEqual(Buffer.from(await saved.arrayBuffer()),bytes);
});
