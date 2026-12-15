// From QNX-Hub with jsdom in NODE_PATH, run node --experimental-vm-modules scripts/project-dom.cjs
// Integration checks for the built-in catalog. POSTs are limited to validation, comparisons, local runs,
// bundle export and proposal preparation/inspection. No listener or checkout writes.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const { Readable } = require('node:stream'),
  { webcrypto } = require('node:crypto');
const { JSDOM } = require('jsdom');
async function main() {
  const { hubServer } = await import('../lib/server.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-market-'));
  // An explicit registry would suppress archived QEMU reports. Only history goes into temp.
  const server = hubServer({ data: dir });
  const handler = server.listeners('request')[0];
  const origin = 'http://127.0.0.1:4173';
  const comparisons = [];
  let community,
    catalog,
    proposal,
    failProof = false,
    download,
    upload;
  const api = async (route, options = {}) => {
    const url = new URL(route, origin);
    assert.equal(url.origin, origin);
    if (options.method === 'POST')
      assert(
        /^\/api\/(?:run|compare|validate|bundle|zip|changes\/prepare|changes\/inspect)$/.test(url.pathname),
        url.pathname
      );
    const req = Object.assign(Readable.from(options.body ? [Buffer.from(options.body)] : []), {
      url: url.pathname,
      method: options.method || 'GET',
      headers: { host: url.host, ...Object.fromEntries(new Headers(options.headers)) },
      socket: { localPort: 4173 },
    });
    const headers = new Headers();
    let status = 0,
      body;
    await handler(req, {
      setHeader(k, v) {
        headers.set(k, v);
      },
      writeHead(n, h) {
        status = n;
        for (const [k, v] of Object.entries(h)) headers.set(k, v);
      },
      end(value) {
        body = value;
      },
    });
    if (url.pathname === '/api/community') {
      if (failProof)
        return new Response(JSON.stringify({ error: 'missing report fixture' }), { status: 500 });
      community = JSON.parse(body);
    }
    if (url.pathname === '/api/catalog') catalog = JSON.parse(body);
    if (url.pathname === '/api/compare' && status === 200) comparisons.push(JSON.parse(options.body));
    if (url.pathname === '/api/changes/prepare' && status === 200) proposal = JSON.parse(body);
    if (status !== 200 && !url.pathname.includes('changes/prepare'))
      assert.fail(route + ' · ' + status + ' · ' + String(body).slice(0, 120));
    return new Response(body, { status, headers });
  };
  let dom;
  try {
    const home = await (await api('/')).text();
    dom = new JSDOM(home, { url: origin + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window,
      doc = w.document,
      context = dom.getInternalVMContext(),
      source = new Map();
    Object.assign(w, {
      TextDecoder,
      TextEncoder,
      structuredClone,
      fetch: api,
      Response,
      Blob,
      scrollTo() {},
    });
    Object.defineProperty(w, 'crypto', { value: webcrypto });
    w.HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    w.HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.matchMedia = () => ({ matches: false, addEventListener() {} });
    w.URL.createObjectURL = (blob) => {
      download = { blob };
      return 'blob:test';
    };
    w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = function () {
      if (this.download) download.name = this.download;
    };
    w.HTMLInputElement.prototype.click = function () {
      if (this.type === 'file' && upload) {
        Object.defineProperty(this, 'files', {
          value: [{ size: upload.length, text: async () => upload }],
        });
        this.onchange();
      }
    };
    const link = async (id, parent) => {
      const url = new URL(id, parent?.identifier || origin);
      if (!source.has(url.href)) {
        const response = await api(url);
        if (url.pathname.endsWith('.json')) {
          assert.match(response.headers.get('content-type'), /application\/json/);
          const data = await response.json();
          source.set(url.href, new vm.SyntheticModule(['default'], function () {
            this.setExport('default', data);
          }, { identifier: url.href, context }));
        } else {
          assert.match(response.headers.get('content-type'), /javascript/);
          source.set(
            url.href,
            new vm.SourceTextModule(await response.text(), { identifier: url.href, context })
          );
        }
      }
      return source.get(url.href);
    };
    const css = doc.createElement('style');
    css.textContent = await (await api('/community.css')).text();
    doc.head.appendChild(css);
    assert(css.sheet?.cssRules.length, 'project stylesheet should parse');
    const app = await link('/app.mjs');
    await app.link(link);
    await app.evaluate();
    const $ = (s) => doc.querySelector(s),
      all = (s) => Array.from(doc.querySelectorAll(s));

    const wait = async (cb) => {
      for (let i = 0; i < 1000; i++) {
        if (cb()) return;
        await new Promise((done) => setTimeout(done, 10));
      }
      assert.fail(String(cb) + ' ' + $('#dialog').textContent + ' ' + $('#feedback').textContent);
    };
    const nav = async (hash) => {
      if (w.location.hash === hash) return;
      w.location.hash = hash;
      await new Promise((done) => w.addEventListener('hashchange', done, { once: true }));
    };
    const click = async (selector) => {
      const el = $(selector);
      assert(el, selector);
      el.click();
      await wait(() => !el.hasAttribute('data-busy'));
    };
    const fill = (selector, value, type = 'input') => {
      const el = $(selector);
      assert(el, selector);
      el.value = value;
      el.dispatchEvent(new w.Event(type, { bubbles: true }));
    };
    const act = (name) => click('[data-act="' + name + '"]');
    const close = () => click('#dialog [data-act="close"]');
    const history = async () => (await api('/api/history', {
      headers: { 'x-qnx-hub': $('meta[name="hub-session"]').content },
    })).json();
    const compareRuns = async (id, version) => {
      const recipe = catalog.versions[id].find(r => r.version === version);
      const pair = community.entries.filter(({ report }) =>
        report.recipeId === id && report.version === version);
      assert.equal(pair.length, 2);
      const count = comparisons.length;
      await act('community-compare');
      assert.equal(comparisons.length, count + 1);
      const [before, after] = pair.map(({ report }) => ({ recipe, report }));
      assert.deepEqual(comparisons.at(-1), { before, after });
      assert($('#dialog[open] #e-compare-runs'));
      assert.equal(all('#e-compare-runs tbody tr').length, recipe.steps.length);
      assert.deepEqual(all('#e-compare-runs .e-proof code').map(el => el.title),
        [before.report.digest, pair[0].capture, pair[1].capture]);
    };
    const release = '#workflow/posix-baseline/1.0.0';
    assert.equal(community.entries.length, 18);

    const releases = Object.values(catalog.versions).flat();
    let runs = 0,
      installs = 0,
      selectors = 0,
      proofs = 0;
    for (const r of releases) {
      await nav('#workflow/' + r.id + '/' + r.version);
      assert.equal($('main h1').textContent, r.name);
      const native = r.steps.some((s) => catalog.steps[s].native);
      const primary = all('main .blue');
      assert.equal(primary.length, 1);
      assert.equal(primary[0].dataset.act, native ? 'install' : 'run');
      assert.equal(all('main [data-act="install"]').length, 1);
      assert.equal(all('main [data-act="fork"]').length, 1);
      assert.equal(all('main [data-act="save"]').length, 1);
      assert.equal(all('main [data-act="json"]').length, 1);
      assert.equal(all('main .e-probes .step-line').length, r.steps.length);
      assert.equal(all('main .e-evidence dt').length, native ? 2 : 3);
      assert.equal($('.e-evidence code').textContent, 'v' + r.version);
      assert.equal(!!$('#e-version'), catalog.versions[r.id].length > 1);
      const expected = community.entries.filter(
        (x) => x.report.recipeId === r.id && x.report.version === r.version
      );
      assert.equal(all('.e-record').length, expected.length);
      assert.equal(all('main [data-act="community-compare"]').length, expected.length === 2 ? 1 : 0);
      assert.equal(all('.e-reports').length, expected.length ? 1 : 0);
      assert.equal(all('.e-reports[open]').length, 0);
      if (expected.length) {
        $('.e-reports summary').click();
        assert($('.e-reports').open);
      }
      for (const [i, entry] of expected.entries()) {
        const row = all('.e-record')[i];
        assert.equal(row.querySelector('tbody').children.length, entry.report.results.length);
        assert.equal(row.querySelector('time').dateTime, entry.report.createdAt);
        assert.equal(row.querySelector('code').title, entry.report.digest);
        await click('[data-act="community-report"][data-index="' + i + '"]');
        assert.deepEqual(JSON.parse(await download.blob.text()), entry.report);

        proofs++;
      }
      if (expected.length) {
        assert.match($('.e-evidence').textContent, /QEMU timings reflect emulation/);
        assert.match($('.e-evidence').textContent, /2 passed/);
      } else {
        assert.match($('.e-evidence').textContent, /No shared runs/);
        assert.match($('.e-evidence').textContent, /Building a bundle alone doesn’t run the checks/);
      }
      await act('json');
      assert.equal(download.name, r.id + '@' + r.version + '.json');
      assert.deepEqual(JSON.parse(await download.blob.text()), r);
      if (native) installs++;
      else runs++;
      if ($('#e-version')) selectors++;
    }
    console.log(
      'PASS project versions',
      releases.length,
      'portable',
      runs,
      'native',
      installs,
      'selectors',
      selectors,
      'archived report downloads',
      proofs
    );
    await nav('#changes');
    await compareRuns('clock-check', '1.1.0');
    assert(!$('#e-probe'));
    assert($('#e-compare-runs .e-diff'));
    assert.deepEqual(all('#e-compare-runs tbody td').map(el => el.textContent), ['1 ms', '251 ns', '251 ns']);
    assert.equal($('#e-verdict').getAttribute('role'), 'status');
    assert.equal($('#e-limit').value, '250');
    assert.match($('#e-verdict').textContent, /0\/2/);
    await click('[data-trial="251"]');
    assert.equal($('#e-limit').value, '251');
    assert.match($('#e-verdict').textContent, /2\/2/);
    await click('[data-trial="250"]');
    assert.match($('#e-verdict').textContent, /0\/2/);
    for (const limit of ['', '0', '250.5', '10000000001']) {
      fill('#e-limit', limit);
      assert.equal($('#e-limit').getAttribute('aria-invalid'), 'true');
      assert($('[data-act="community-fork-limit"]').disabled);
    }
    fill('#e-limit', '251');
    assert.match($('#e-verdict').textContent, /2\/2/);
    await act('community-fork-limit');
    await wait(() => $('.fork-source'));
    assert.equal($('.fork-source a').hash, '#workflow/clock-check/1.1.0');
    assert.equal($('[data-limit="clock"]').value, '251');
    await act('propose');
    assert.match($('#dialog').textContent, /1\.1\.0 → v1\.1\.1/);
    assert(all('#dialog .e-diff ins').some(el => el.textContent === 'clock ≤ 251 ns'));
    await close();
    assert.deepEqual(await history(), []);
    console.log('PASS two QNX clock recordings cross the 250 → 251 ns threshold and fork without a new run');
    await nav('#workflow/clock-check/1.1.0');
    $('#e-version').focus();
    fill('#e-version', '1.0.0', 'change');
    await wait(() => all('.e-record').length === 0);
    assert.equal($('#e-version').value, '1.0.0');
    assert.equal(doc.activeElement, $('#e-version'));
    assert.equal($('.e-evidence code').textContent, 'v1.0.0');
    assert(!$('main [data-act="community-compare"]'));
    assert($('main a[href="#workflow/clock-check/1.1.0"]'));
    await act('fork');
    await wait(() => $('.fork-source'));
    assert.equal($('.fork-source a').hash, '#workflow/clock-check/1.0.0');
    assert(!$('.fork-source [data-act="propose"]'));
    await nav('#workflow/clock-check/unknown');
    assert.match($('main h1').textContent, /Release unavailable/);
    console.log('PASS version switch, archive isolation, old-version fork, missing release');
    await nav(release);
    const save = $('main [data-act="save"]');
    assert.equal(save.getAttribute('aria-pressed'), 'false');
    assert.equal(save.textContent.trim(), 'Save');
    save.focus();
    await act('save');
    assert.equal(save.getAttribute('aria-pressed'), 'true');
    assert.equal(save.textContent.trim(), 'Saved');
    assert.equal(doc.activeElement, save);
    assert.deepEqual(JSON.parse(w.localStorage.getItem('hub:saved')), ['posix-baseline']);
    await nav('#registry');
    await act('only-saved');
    assert.equal(all('#cards .card').length, 1);
    assert($('#cards a[href="' + release + '"]'));
    fill('#search', 'unmatched-123');
    assert.equal($('.market-empty h3').textContent, 'No saved workflows match your search');
    assert(!$('.market-summary [data-act="reset"]').hidden);
    fill('#search', '');
    await nav(release);
    assert.equal($('main [data-act="save"]').getAttribute('aria-pressed'), 'true');
    await act('save');
    assert.deepEqual(JSON.parse(w.localStorage.getItem('hub:saved')), []);
    await act('details');
    assert($('#reviewer'));
    assert.match($('#modal-title').textContent, /Reviews.*POSIX baseline.*1\.0\.0/);
    assert(!$('#dialog [data-act="run"]'));
    await close();
    console.log('PASS save toggle, keyboard focus, saved-only list, unsave and release reviews');

    await nav(release);
    assert($('#e-runs').hidden);
    await act('run');
    assert.equal($('#modal-title').textContent, 'Checks passed');
    assert.match($('#dialog').textContent, /Results apply only to the host/);
    assert.match($('#e-runs').textContent, /1 private run/);
    assert(!$('#e-runs').hidden);
    assert.equal(all('.e-evidence dd')[2].textContent, 'No shared runs');
    assert.equal(all('.e-record').length, 2);
    await click('#dialog [data-act="run"]');
    assert.match($('#e-runs').textContent, /2 private runs/);
    await close();
    const privateRuns = await history();
    assert.equal(privateRuns.length, 2);
    await compareRuns('posix-baseline', '1.0.0');
    fill('#e-probe', 'mutex', 'change');
    assert.equal($('#e-limit').value, '294');
    assert.match($('#e-verdict').textContent, /1\/2/);
    fill('#e-limit', '334');
    assert.match($('#e-verdict').textContent, /2\/2/);
    await close();
    assert.deepEqual(await history(), privateRuns);
    console.log('PASS switching probes compares both QNX recordings and leaves private host reports intact');
    await act('install');
    assert.equal($('#target').value, 'x86_64');
    assert.equal(all('#target option').length, 3);
    fill('#target', 'aarch64le', 'change');
    await wait(() => $('#target') && !$('#target').disabled && $('#target').value === 'aarch64le');
    await click('#dialog [data-act="zip"]');
    assert(download.name.endsWith('aarch64le.zip'));
    await close();
    console.log(
      'PASS two private host runs separate from shared evidence and target-specific installer ZIP'
    );
    await act('fork');
    await wait(() => $('.fork-source'));
    assert.equal($('.fork-source a').hash, release);
    await act('propose');
    for (const op of ['community-run', 'community-native', 'community-attach']) {
      await act(op);
      assert.match($('#dialog .alert').textContent, /Change the probes, sample count or timing limits/);
      assert(!$('#target'));
    }
    await close();
    fill('[data-field="samples"]', '600');
    await act('propose');
    assert.equal($('#modal-title').textContent, 'Propose changes');
    assert.match($('#dialog').textContent, /1\.0\.0 → v1\.0\.1/);
    assert.equal($('#dialog .e-diff del').textContent, '500');
    assert.equal($('#dialog .e-diff ins').textContent, '600');
    assert.equal($('#dialog details').open, false);
    assert.equal(doc.activeElement, $('#e-name'));
    fill('#e-name', 'QA contributor');
    fill('#e-note', 'One hundred more samples.');
    await act('community-run');
    assert.equal($('#modal-title').textContent, 'Changes ready for review');
    assert.match($('#dialog').textContent, /Host · /);
    assert.equal(doc.activeElement, $('#modal-title'));
    assert.equal(all('#dialog tbody tr').length, 4);
    assert(!$('#dialog [data-act="community-accept"]'));
    await act('community-download');
    assert.equal(download.name, proposal.key + '.json');
    const proposed = JSON.parse(await download.blob.text());
    assert.deepEqual(proposed, proposal.change);
    assert.equal(proposed.report.version, '1.0.1');
    assert.equal(proposed.report.target, 'host');
    assert.equal(proposed.report.samples, 600);
    await act('community-preview');
    assert.match($('#dialog [data-act="community-accept"]').textContent, /Accept changes locally/);
    await close();
    await nav('#changes');
    assert($('[data-act="community-example"]'));
    upload = JSON.stringify(proposed);
    await act('community-import');
    await wait(() => $('#dialog[open] [data-act="community-accept"]'));
    assert.match($('#dialog').textContent, /Hub reruns the checks on this host/);
    await close();
    console.log(
      'PASS fork → edit → run → download proposal → preview → re-import for local review without acceptance'
    );

    // Exercise the maintainer's stale-proposal gate with a real run from the old clock recipe.
    const base = catalog.versions['clock-check'].find((r) => r.version === '1.0.0');
    const request = {
      base,
      candidate: { ...base, version: '1.0.1', samples: 225 },
      contributor: 'QA contributor',
      summary: 'Measure 25 extra clock reads.',
    };
    const stale = await (
      await api('/api/changes/prepare', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-qnx-hub': $('meta[name="hub-session"]').content },
        body: JSON.stringify(request),
      })
    ).json();
    assert.equal(stale.current, false);
    upload = JSON.stringify(stale.change);
    await act('community-import');
    await wait(() => $('#dialog[open] [data-act="community-download"]'));
    assert(!$('#dialog [data-act="community-accept"]'));
    assert.match($('#dialog').textContent, /out of date.*v1\.1\.0/);
    await close();
    console.log('PASS stale version cannot be accepted after re-import');
    await nav('#workflow/mailbox-pair/1.0.0');
    await act('install');
    assert.equal(all('#target option').length, 2);
    assert(!$('#target option[value="host"]'));
    await close();
    await act('fork');
    await wait(() => $('.fork-source'));
    fill('[data-field="samples"]', '620');
    await act('propose');
    assert(!$('#dialog [data-act="community-run"]'));
    fill('#e-name', 'QA native');
    fill('#e-note', 'Native version only.');
    await act('community-native');
    assert($('#target'));
    assert.match($('#dialog').textContent, /mailbox-pair@1\.0\.1/);
    assert.match($('#dialog').textContent, /reopen Propose changes in this tab and select Attach report/);
    fill('#target', 'aarch64le', 'change');
    await wait(() => $('#target') && !$('#target').disabled && $('#target').value === 'aarch64le');
    assert.match($('#dialog').textContent, /Attach report for mailbox-pair@1\.0\.1/);
    await close();
    await act('propose');
    assert.equal($('#e-name').value, 'QA native');
    fill('#e-note', 'Updated note');
    await close();
    await act('propose');
    assert.equal($('#e-name').value, 'QA native');
    assert.equal($('#e-note').value, 'Updated note');
    upload = JSON.stringify(community.entries.find((e) => e.report.recipeId === 'mailbox-pair').report);
    await act('community-attach');
    await wait(() => !$('#dialog .alert').hidden);
    assert.match($('#dialog .alert').textContent, /mismatch/);
    assert(!$('#dialog [data-act="community-accept"]'));
    await close();
    console.log(
      'PASS QNX-only install and proposal, preserved contributor input, rejected old-version report'
    );
    await nav('#changes');
    await act('community-example');
    failProof = true;
    await act('community-run');
    assert($('#dialog [data-act="community-download"]'));
    await close();
    await nav(release);
    assert.match($('main [role="alert"]').textContent, /Couldn’t load community data.*missing report fixture/);
    assert(!$('.e-evidence dd'));
    assert(!$('.e-record'));
    assert(!$('main [data-act="community-compare"]'));
    assert(!$('#e-runs').hidden);
    console.log('PASS unavailable evidence warning with private history intact');

    assert(!server.listening);
  } finally {
    dom?.window.close();
    fs.rmSync(dir, { force: true, recursive: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
