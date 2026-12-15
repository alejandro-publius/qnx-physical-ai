// Run with node --test tools/port-review/ui.test.cjs and jsdom on NODE_PATH.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Blob, File } = require('node:buffer');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setImmediate: settled } = require('node:timers/promises');
const { JSDOM, VirtualConsole } = require('jsdom');
const { portReview } = require('../../web/port-review.mjs');
const evidence = require('./observations.json');
const sample = id => readFileSync(join(__dirname, '../guest-proof/junit/set-' + id + '.xml'), 'utf8');
const xml = name => '<testsuite><testcase name="' + name + '"/></testsuite>';
const file = text => new File([text], 'PRIVATE-file.xml', { type: 'application/xml' });
const h = value => String(value ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

function review(t) {
  const errors = [], downloads = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM('<main></main>', { url: 'https://hub.invalid/#port-review', virtualConsole });
  const { document, DOMParser, Event } = dom.window;
  const main = document.querySelector('main');
  const bindings = { document, DOMParser, Blob, matchMedia: () => ({ matches: false }),
    fetch() { errors.push('Unexpected network request'); throw Error('Network access disabled'); } };
  for (const [key, value] of Object.entries(bindings)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : delete globalThis[key]);
  }
  t.after(() => {
    dom.window.close();
    assert.deepEqual(errors, []);
  });
  const render = () => portReview({ main, h, download: (name, blob) => downloads.push({ name, blob }) });
  const get = id => document.getElementById('pv-' + id);
  const all = selector => Array.from(main.querySelectorAll(selector));
  const mode = key => {
    main.querySelector('[data-mode="' + key + '"]').click();
    assert.deepEqual(all('[data-mode][aria-pressed="true"]').map(b => b.dataset.mode), [key]);
  };
  const set = (id, value) => {
    const control = get(id);
    control.value = value;
    assert.equal(control.value, value);
    control.dispatchEvent(new Event(id === 'find' ? 'input' : 'change', { bubbles: true }));
  };
  // Simulate a picker change without giving jsdom filesystem or network access.
  const upload = (id, selected) => {
    const input = get(id);
    Object.defineProperty(input, 'files', { configurable: true, value: selected ? [selected] : [] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return settled();
  };
  const save = async (id, name, type = 'application/json') => {
    assert.equal(get(id).hidden, false);
    get(id).click();
    assert.equal(downloads.length, 1);
    const entry = downloads.pop();
    assert.equal(entry.name, name);
    assert.equal(entry.blob.type, type);
    if (type === 'application/zip') return Buffer.from(await entry.blob.arrayBuffer());
    const body = await entry.blob.text();
    return type === 'application/json' ? JSON.parse(body) : body;
  };
  render();
  return { main, render, get, all, mode, set, upload, save };
}

test('published table links every verdict to the pinned log and leaves the missing side blank', t => {
  const { get, all, set } = review(t);
  assert.equal(all('#pv-rows button').length, 11);
  assert.equal(get('focus').querySelector('code').textContent, 'test_json_patch');
  const porter = 'https://github.com/thegoodengineers/qnx-porter/blob/8e3ba5784faf392b9f3e978c79a5d07512dad7fb/';
  const pilot = 'https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/';
  assert.deepEqual(all('#pv-rows tr:first-child a').map(a => a.href), [
    porter + 'ports/json-c/logs/tests.log#L29', pilot + 'results/serial_x86_64_final2.log#L54',
  ]);
  assert.ok(all('#pv-focus a').some(a => a.href === porter + 'ports/json-c/qnx.patch'));
  set('outcome', 'all');
  const table = all('#pv-rows tr');
  assert.equal(table.length, 423);
  const expected = new Map();
  const labels = { PASS: 'Passed', FAIL: 'Failed', TIMEOUT: 'Timed out', SKIP: 'Skipped', null: 'No result' };
  for (const lib of evidence.libraries) {
    for (const [name, a, left, b, right] of lib.tests) {
      expected.set(lib.name + ':' + name, [
        [labels[a], left ? porter + 'ports/' + lib.name + '/logs/tests.log#L' + left : null],
        [labels[b], right ? pilot + 'results/serial_x86_64_' + lib.run + '.log#L' + right : null],
      ]);
    }
  }
  for (const row of table) {
    const key = row.querySelector('small').textContent + ':' + row.querySelector('button').textContent;
    assert.deepEqual(Array.from(row.querySelectorAll('td'), td =>
      [td.querySelector('.pv-verdict').textContent, td.querySelector('a')?.href ?? null]), expected.get(key), key);
    assert.ok(expected.delete(key));
  }
  assert.equal(expected.size, 0);
  for (const link of all('a[target]')) {
    assert.equal(link.target, '_blank');
    assert.ok(link.relList.contains('noopener') && link.relList.contains('noreferrer'));
  }
  set('outcome', 'unpaired');
  assert.equal(all('#pv-rows button').length, 1);
  assert.equal(get('focus').querySelector('code').textContent, 'unit_test');
  assert.equal(all('#pv-rows a').length, 1);
  assert.equal(get('download').hidden, true);
});

test('narrow-screen selection focuses and scrolls to the chosen evidence only on activation', t => {
  const { get, all, set } = review(t);
  globalThis.matchMedia = () => ({ matches: true });
  const focus = get('focus'), calls = [];
  focus.scrollIntoView = options => calls.push(options.block);
  set('library', 'open62541');
  assert.deepEqual(calls, []);
  const button = all('#pv-rows button').find(b => b.textContent === 'check_client_subscriptions');
  assert.equal(button.getAttribute('aria-controls'), focus.id);
  button.click();
  assert.equal(document.activeElement, focus);
  assert.equal(focus.querySelector('code').textContent, button.textContent);
  assert.deepEqual(calls, ['start']);
});

test('the retest plan follows the filters, excludes nonconflicts and resets after clearing the search', async t => {
  const { get, all, set, save } = review(t);
  const plan = () => save('download', 'QNX-retest-plan.json');
  const original = await plan();
  assert.equal(original.tasks.length, 11);
  assert.equal(new Set(original.tasks.map(task => task.program)).size, 11);
  assert.equal(original.state, 'prepared');
  set('library', 'nng');
  const buttons = all('#pv-rows button');
  assert.equal(buttons.length, 5);
  buttons[2].click();
  assert.equal(get('focus').querySelector('code').textContent, buttons[2].textContent);
  assert.deepEqual(all('#pv-rows [aria-pressed="true"]'), [buttons[2]]);
  set('find', '  INPROC_LAT ');
  const single = await plan();
  assert.deepEqual(single.tasks.map(task => task.program), ['nng.inproc_lat']);
  assert.deepEqual(single.tasks[0].observations.map(o => o.log), all('#pv-rows a').map(a => a.href));
  assert.deepEqual(single.tasks[0].observations.map(o => o.status), ['PASS', 'TIMEOUT']);
  assert.ok(single.tasks[0].observations.every(o => /^[a-f0-9]{64}$/.test(o.logSHA256)));
  set('find', 'does-not-exist');
  assert.equal(get('focus').hidden, true);
  assert.equal(get('focus').textContent, '');
  assert.equal(get('download').hidden, true);
  assert.equal(all('#pv-rows button').length, 0);
  set('find', '');
  assert.equal(get('focus').hidden, false);
  assert.equal((await plan()).tasks.length, 5);
  set('library', '');
  for (const [key, count] of [['neither', 22], ['both', 389]]) {
    set('outcome', key);
    assert.equal(all('#pv-rows button').length, count);
    assert.equal(get('download').hidden, true);
  }
  set('outcome', 'all');
  assert.deepEqual(await plan(), original);
});

test('sample pairs show the lost LCD pass, open the selected review and save both exact XML reports', async t => {
  const { mode, get, all, set, save } = review(t);
  mode('guest');
  const passes = { 35: 4, 61: 6, 63: 7 };
  for (const pair of ['35-61', '61-63', '35-63', '35-61']) {
    set('pair', pair);
    const [a, b] = pair.split('-');
    assert.equal(get('notice').querySelector('strong').textContent, passes[a] + '/7 → ' + passes[b] + '/7 passed');
    assert.equal(all('#pv-result tbody tr').length, 7);
    assert.equal(get('content').querySelector('a[href*="challenge.html"]').hash, '#' + pair);
    const lost = all('#pv-result tbody tr').filter(tr => tr.lastElementChild.textContent === 'Lost pass');
    assert.deepEqual(lost.map(tr => tr.firstElementChild.textContent), b === '61' ? ['LCD 1602'] : []);
    assert.equal(await save('xml-a', 'set-' + a + '.xml', 'application/xml'), sample(a));
    assert.equal(await save('xml-b', 'set-' + b + '.xml', 'application/xml'), sample(b));
  }
});

test('Your files renders escaped identities and downloads only the comparison, excluding report details', async t => {
  const { mode, main, get, all, upload, save } = review(t);
  mode('mine');
  const report = outcome => file('<testsuite name="PRIVATE-suite" hostname="PRIVATE-host">' +
    '<properties><property name="PRIVATE-key" value="PRIVATE-value"/></properties>' +
    '<testcase classname="Core" name="&lt;img src=x onerror=bad&gt;" file="/PRIVATE/file.c">' +
    '<system-out><![CDATA[PRIVATE <script>bad()</script>]]></system-out>' + outcome + '</testcase>' +
    '<testcase name="always"><system-err>PRIVATE-log</system-err></testcase></testsuite>');
  await upload('after', report('<error message="PRIVATE-error">PRIVATE-stack</error>'));
  assert.match(get('notice').textContent, /both reports/i);
  assert.equal(get('own-save'), null);
  await upload('before', report(''));
  assert.match(get('notice').textContent, /2\/2 → 1\/2/);
  assert.equal(all('#pv-result tbody tr').length, 2);
  assert.equal(all('#pv-result tbody th')[0].textContent, 'Core::<img src=x onerror=bad>');
  assert.equal(all('img, script, [onerror], iframe, object').length, 0);
  assert.doesNotMatch(main.innerHTML, /PRIVATE/);
  const comparison = await save('own-save', 'Test-comparison.json');
  assert.equal(comparison.format, 'qnx-hub/junit-comparison/1');
  assert.match(comparison.scope, /unverified/);
  assert.doesNotMatch(JSON.stringify(comparison), /PRIVATE/);
  assert.deepEqual(comparison.rows[0], {
    name: 'Core::<img src=x onerror=bad>', left: 'PASS', right: 'ERROR', change: 'Lost pass',
  });
  await upload('after', null);
  assert.equal(get('result').textContent, '');
  assert.equal(get('own-save'), null);
});

test('invalid, unreadable and oversized files clear stale results without exposing private errors', async t => {
  const { mode, main, get, upload } = review(t);
  mode('mine');
  const valid = file(xml('valid'));
  await upload('before', valid);
  let oversizeReads = 0;
  for (const rejected of [
    file(''), file('<testsuite name="PRIVATE">'), file(Uint8Array.of(0xff, 0xff)),
    file('<testsuite tests="2"><testcase name="PRIVATE"/></testsuite>'),
    file('<!DOCTYPE testsuite SYSTEM "file:///PRIVATE">' + xml('valid')),
    file('<testsuite><testcase name="PRIVATE"/><testcase name="PRIVATE"/></testsuite>'),
    { size: 2 * 1024 * 1024 + 1, arrayBuffer() { oversizeReads++; } },
    { size: 7, async arrayBuffer() { throw Error('Access denied /PRIVATE/suite.xml'); } },
  ]) {
    await upload('after', valid);
    assert.ok(get('own-save'));
    await upload('after', rejected);
    assert.match(get('notice').textContent, /could not compare/i);
    assert.doesNotMatch(main.innerHTML, /PRIVATE/);
    assert.equal(get('result').textContent, '');
    assert.equal(get('own-save'), null);
  }
  assert.equal(oversizeReads, 0);
});

test('a different set of names is distinct from losing a shared pass to a skip', async t => {
  const { mode, get, all, upload, save } = review(t);
  mode('mine');
  const report = (id, inner = '') => file('<testsuite><testcase name="' + id + '"/>' +
    '<testcase name="same">' + inner + '</testcase></testsuite>');
  await upload('before', report('removed'));
  await upload('after', report('introduced'));
  assert.match(get('notice').textContent, /test list changed/i);
  const changed = await save('own-save', 'Test-comparison.json');
  assert.deepEqual([changed.lost, changed.gained, changed.missing, changed.added], [0, 0, 1, 1]);
  assert.deepEqual(all('#pv-result tbody tr').map(tr => tr.lastElementChild.textContent).sort(),
    ['Added', 'Missing', 'Unchanged']);
  await upload('after', report('introduced', '<skipped/>'));
  const skipped = await save('own-save', 'Test-comparison.json');
  assert.deepEqual([skipped.lost, skipped.gained, skipped.missing, skipped.added], [1, 0, 1, 1]);
  assert.match(get('notice').textContent, /skipped/i);
  assert.equal(skipped.rows.find(row => row.name === 'same').right, 'SKIP');
  await upload('after', file(xml('unrelated')));
  assert.match(get('notice').textContent, /no matching test names/i);
});

test('late success or failure cannot replace a newer comparison or a cleared file selection', async t => {
  const { mode, get, upload, save } = review(t);
  mode('mine');
  await upload('before', file(xml('fresh')));
  for (const action of ['success', 'failure', 'clear']) {
    const previous = Promise.withResolvers();
    await upload('after', { size: 100, arrayBuffer: () => previous.promise });
    assert.match(get('notice').textContent, /Reading/);
    assert.equal(get('own-save'), null);
    await upload('after', action === 'clear' ? null : file(xml('fresh')));
    const view = get('content').innerHTML;
    if (action === 'failure') previous.reject(Error('PRIVATE'));
    else previous.resolve(await file(xml('stale')).arrayBuffer());
    await settled();
    assert.equal(get('content').innerHTML, view);
    if (action === 'clear') assert.equal(get('own-save'), null);
    else {
      const comparison = await save('own-save', 'Test-comparison.json');
      assert.deepEqual(comparison.rows.map(r => r.name), ['fresh']);
    }
  }
});

test('mode changes and remounts isolate pending reads and never duplicate active controls or downloads', async t => {
  const { mode, render, get, all, upload, save } = review(t);
  mode('mine');
  const pending = Promise.withResolvers();
  await upload('before', { size: 10, arrayBuffer: () => pending.promise });
  await upload('after', file(xml('stale')));
  mode('guest');
  mode('guest');
  assert.equal(all('#pv-content select').length, 1);
  assert.equal(all('#pv-result button').length, 2);
  mode('mine');
  assert.equal(all('input[type=file]').length, 3);
  assert.equal(get('third').hidden, true);
  assert.equal(get('clear').hidden, true);
  assert.equal(get('before').files.length, 0);
  await upload('before', file(sample(35)));
  await upload('after', file(sample(63)));
  pending.resolve(await file(xml('stale')).arrayBuffer());
  await settled();
  assert.match(get('notice').textContent, /4\/7 → 7\/7/);
  assert.equal((await save('own-save', 'Test-comparison.json')).afterPass, 7);
  mode('published');
  render();
  render();
  assert.equal(all('[data-mode]').length, 3);
  assert.equal(all('input[type=file]').length, 0);
  assert.equal(all('[id]').length, new Set(all('[id]').map(node => node.id)).size);
  assert.equal(all('#pv-rows [aria-pressed=true]').length, 1);
  assert.equal((await save('download', 'QNX-retest-plan.json')).tasks.length, 11);
});

test('public histories keep every observation accessible and link back to the archived lines', t => {
  const { get, all, set, mode } = review(t);
  const history = require('../../web/port-history.mjs').default;
  for (const [key,losses,total] of [['libarchive',2,180],['libxml2',1,23],['libjpeg-turbo',8,672]]) {
    set('case', key);
    assert.equal(document.location.hash, '#port-review/'+key);
    assert.equal(all('#pv-trace tr').length, losses);
    if (key==='libarchive') {
      assert.deepEqual(all('#pv-trace tr th').map(x=>x.textContent), ['bsdcpio_test_owner_parse','bsdunzip_test_not_exist']);
      assert.match(get('trace').textContent,/Pass restored/);
      assert.match(get('panel').textContent,/32 of 32.*44 failed.*33 skipped/);
    } else if (key==='libjpeg-turbo') {
      assert.equal(all('#pv-trace td:last-child a').filter(a=>a.textContent.includes('new input')).length,4);
      assert.match(get('panel').textContent,/8 of 8 encodes matched/);
      assert.equal(all('.pv-retest-table tbody tr').length,8);
    } else {
      assert.match(get('panel').textContent,/4 of 6 runs wrote to stderr/);
      assert.deepEqual(all('.pv-retest-table tbody .bad').map(e=>e.textContent),['21','1,641','1,470','1,242']);
      assert.match(get('panel').textContent,/7\/8 passed → 7\/8 passed \(14 skipped\)/);
    }
    get('expand').click();
    assert.equal(all('#pv-trace tr').length, total);
    const records=new Map(history[key].rows.map(r=>[r[0].replace(/^qnx-target::/,''),r]));
    for(const row of all('#pv-trace tr')){
      const testName=row.firstElementChild.textContent;
      const expected=records.get(testName);
      assert.ok(records.delete(testName));
      history[key].logs.forEach((file,i)=>{
        const link=row.children[i+1].querySelector('a');
        const line=expected[i*2+2];
        if(line) {
          const parts=file.split('/');
          parts.splice(2,0,'blob');
          assert.equal(link.href,'https://github.com/'+parts.join('/')+'#L'+line);
        } else assert.equal(link,null);
      });
    }
    assert.equal(records.size,0);
    get('expand').click();
    mode('guest');
    mode('published');
    assert.equal(get('case').value,key);
    assert.equal(all('#pv-trace tr').length,losses);
  }
  set('case','matched');
  assert.equal(all('#pv-rows button').length,11);
  assert.equal(document.location.hash,'#port-review');
});

test('reviewing a third report retains gains and allows recovery after a bad upload', async t => {
  const { mode, get, all, upload, save }=review(t);
  mode('guest');
  get('pair').value='35-61-63';
  get('pair').dispatchEvent(new document.defaultView.Event('change'));
  assert.equal(await save('xml-c','set-63.xml','application/xml'),sample(63));
  assert.equal(get('go').querySelector('a').hash,'#35-61');
  mode('mine');
  assert.equal(get('third').hidden,true);
  await upload('before',file(sample(35)));
  await upload('after',file(sample(61)));
  assert.equal(get('third').hidden,false);
  await upload('rerun',file(sample(35)));
  const rollback=await save('own-save','Test-comparison.json');
  assert.deepEqual([rollback.restored,rollback.unresolved,rollback.newLosses,rollback.allPass],[1,0,3,false]);
  assert.equal(all('#pv-result tr')[1].lastElementChild.textContent,'New loss');
  await upload('rerun',file(sample(63)));
  const good=await save('own-save','Test-comparison.json');
  assert.equal(good.format,'qnx-hub/junit-recheck/1');
  assert.equal(good.allPass,true);
  assert.match(get('notice').textContent,/4\/7 → 6\/7 → 7\/7/);
  await upload('rerun',file('<bad/>'));
  assert.equal(get('own-save'),null);
  assert.equal(get('clear').hidden,false);
  get('clear').click();
  await settled();
  assert.equal(get('clear').hidden,true);
  assert.equal((await save('own-save','Test-comparison.json')).lost,1);
  await upload('rerun',file(sample(63)));
  await upload('before',file(sample(61)));
  assert.equal(get('clear').hidden,true);
  assert.equal((await save('own-save','Test-comparison.json')).format,'qnx-hub/junit-comparison/1');
});

test('the browser rejects ambiguous class names even when a missing pass comes back later', async t=>{
  const { mode, get, upload }=review(t);
  mode('mine');
  await upload('before',file('<testsuite><testcase classname="A" name="x"/></testsuite>'));
  await upload('after',file(xml('unrelated')));
  await upload('rerun',file(xml('A::x')));
  assert.match(get('notice').textContent,/same label/);
  assert.equal(get('own-save'),null);
});

test('the CI download is a fixed archive independent of the visitor’s reports', async t=>{
  const {mode,upload,save}=review(t);
  mode('mine');
  const expected=Buffer.from(require('../../web/port-gate.mjs').default,'base64');
  assert.equal(expected.readUInt32LE(),0x04034b50);
  const kit = ()=>save('kit','QNX-Hub-Gate.zip','application/zip');
  assert.deepEqual(await kit(),expected);
  await upload('before',file(xml('PROPRIETARY-test-name')));
  await upload('after',file(sample(61)));
  await upload('rerun',file(sample(63)));
  assert.deepEqual(await kit(),expected);
  assert.equal(expected.includes('PROPRIETARY-test-name'), false);
  for (const name of ['README.md','LICENSE','tools/port-review/gate.mjs','web/port-recheck.mjs','set-63.xml'])
    assert.ok(expected.includes('QNX-Hub-Gate/'+name));
});

test('the local retest stays apart from the two guest boots and clears on malformed input',async t=>{
  const {get,all,set,upload}=review(t);
  set('case','libxml2');
  const output=['HUB-RETEST 1 HOST - - 0','JPEG cjpeg 8 0 0 255 5449','JPEG cjpeg 12 0 0 255 12402',
    'JPEG cjpeg-static 8 0 0 255 5449','JPEG cjpeg-static 12 0 0 255 12402',
    'XML 1 0 1 1 1 0 0 0','XML 2 0 1 1 1 9 2 1','XML 3 0 1 1 1 0 0 0','END',''].join('\n');
  await upload('retest',file(output));
  assert.match(get('local').textContent,/Host control.*origin unverified.*1 of 3 runs/);
  assert.equal(all('.pv-retest-table tbody tr').length,9);
  await upload('retest',file(output.replace('XML 1','XML 2')));
  assert.match(get('local').textContent,/Could not verify/);
  assert.equal(all('.pv-retest-table tbody tr').length,6);
  assert.doesNotMatch(get('panel').textContent,/PRIVATE-file/);
});
