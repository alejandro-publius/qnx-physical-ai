// Run with Node 24 and Chrome. A fresh profile and data folder isolate each run.
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hubServer } from '../lib/server.mjs';

// Runs inside the page. Wait for observable results rather than compiler timing.
async function exercise(offline, sourceZip, studioLanding) {
  const $ = (selector) => document.querySelector(selector);
  const wait = (description, ready) =>
    new Promise((resolve, reject) => {
      const observer = new MutationObserver(check);
      const timer = setTimeout(() => {
        observer.disconnect();
        reject(Error('Waiting for ' + description + '\n' + document.body.innerText.slice(0, 1400)));
      }, 25_000);
      function check() {
        if (!ready()) return;
        observer.disconnect();
        clearTimeout(timer);
        resolve();
      }
      observer.observe(document, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
      check();
    });

  const run = () => $('[data-act="rp-run"]');
  const measured = () => $('#rp-source')?.textContent.includes('Local C');
  if (!offline) {
    for (const name of ['scoreboard', 'platform']) {
      if (name === 'platform') {
        const select = $('#rp-consumer');
        select.value = name;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await wait(
        name + ' ready',
        () => $('#rp-consumer')?.value === name && run() && !run().disabled && !measured(),
      );
      run().click();
      await wait(name + ' local comparison', () => {
        const stage = $('#rp-stage')?.textContent || '';
        return measured() && stage.includes('Mismatch') && stage.includes('12');
      });
    }
    $('[data-act="rp-displays"]').click();
    await wait('one-digit recording', () => $('#rp-sample .rp-bad .rp-sr')?.textContent === '0');
    const digits = $('#rp-digits');
    digits.value = '4';
    digits.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(
      'four-digit recording',
      () =>
        $('#rp-sample .rp-bad .rp-sr')?.textContent === '0000' &&
        $('#rp-sample').textContent.includes('0008') &&
        $('#rp-sample').textContent.includes('0009'),
    );
    $('#dialog [data-act="close"]').click();
    $('#nav a[href="#runs"]').click();
    await wait(
      'two saved comparisons',
      () => document.querySelectorAll('[data-act="rp-open"]').length === 2,
    );
    $('#nav a[href="#registry"]').click();
    await wait('workflow catalog', () => $('#cards [data-act="details"]'));
  }
  const navigate = (page) => $('#nav a[href="#' + page + '"]').click();
  const fits = (page) => {
    if (document.documentElement.scrollWidth > innerWidth + 1)
      throw Error(
        page +
          ' overflows ' +
          innerWidth +
          'px. ' +
          [...document.querySelectorAll('main *')]
            .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
            .slice(0, 12)
            .map(
              (el) =>
                el.tagName +
                '.' +
                el.className +
                '#' +
                el.id +
                ' ' +
                Math.ceil(el.getBoundingClientRect().right),
            )
            .join(', '),
      );
  };
  await wait('workspace navigation', () => $('#nav a[aria-current="page"]'));
  if (studioLanding) {
    await wait('Hardware lab landing page', () =>
      $('#nav a[href="#studio"][aria-current="page"]') && $('#climate-reading')?.textContent.includes('30.469'),
    );
    fits('Hardware lab landing page');
  }
  if (!$('#nav a[href="#home"][aria-current="page"]')) navigate('home');
  await wait('interactive display', () => $('.hq-signal')?.textContent.includes('Displayed 0009'));
  fits('Overview');
  $('#hq-switch').click();
  if (!$('.hq-signal').textContent.includes('Displayed 0005'))
    throw Error('Expected a clean reading.');
  $('#hq-switch').click();
  $('#hq-open').click();
  await wait('handoff of stuck pin', () => $('#bench-observed')?.textContent === '0009');
  navigate('compare');
  await wait(
    'first bad revision',
    () =>
      $('#cmp-verdict')?.textContent.includes('cc185c6d') &&
      $('#cmp-events tr[data-event="5"][data-match="no"]'),
  );
  fits('Compare');
  $('[data-commit="4"]').click();
  await wait('repaired', () => $('#cmp-events tr[data-event="5"][data-match="yes"]'));
  $('[data-commit="5"]').click();
  await wait('reintroduced', () => $('#cmp-events tr[data-event="5"][data-match="no"]'));
  $('#cmp-replay').click();
  await wait('handoff to replay', () => $('#rp-stage')?.textContent.includes('Mismatch'));
  $('[data-act="rp-reduce"]').click();
  await wait('smallest case', () => document.querySelectorAll('.ws-kept li').length === 3);
  $('[data-act="rp-apply-min"]').click();
  await wait('reduced timeline', () => $('#rp-position')?.textContent === '2 / 3');
  fits('Replay');
  if (!offline) {
    run().click();
    await wait('C confirmation', () => measured() && $('#rp-stage').textContent.includes('Mismatch'));
  }
  $('[data-act="rp-bundle"]').click();
  await wait(
    'standalone regression workflow',
    () => $('#dialog [data-act="rp-zip"]') && $('#dialog pre')?.textContent.includes('REPLAY_INPUT'),
  );
  $('#dialog [data-act="close"]').click();
  $('[data-act="rp-store"]').click();
  await wait('new casebook draft', () => $('#cb-events')?.value.trim().split('\n').length === 3);
  $('#cb-id').value = 'workflow-smoke';
  $('#cb-save').click();
  await wait('casebook save', () => !$('#cb-save') && $('#cb-open'));
  fits('Casebook');
  $('#cb-open').click();
  await wait('saved case reopened', () => $('#rp-name')?.textContent === 'workflow-smoke');

  navigate('build');
  await wait('build log editor', () => $('#build-example'));
  $('#build-example').click();
  await wait('build diagnostics', () =>
    $('#build-status')?.textContent.includes('1 new · 1 repeated · 1 no longer seen') &&
    $('#build-results')?.textContent.includes('-lsocket') &&
    document.querySelectorAll('.bl-finding').length === 3,
  );
  fits('Build diagnostics');

  navigate('results');
  await wait('verified host run', () => $('#results-detail')?.textContent.includes('Legacy reproduced'));
  fits('Replay results');
  $('[data-result-check="clock-check.json"]').click();
  await wait('clock samples and p99 limit', () => {
    const detail = $('#results-detail')?.textContent || '';
    return detail.includes('200 samples') && detail.includes('1,000,000');
  });
  fits('Clock results');

  navigate('traces');
  const traceDemo = () =>
    $('#trace-summary')?.textContent.includes('After matches at every event') &&
    $('#trace-position')?.textContent === 'Event 5 of 8' &&
    ['19', '26', 'Old session'].every(text => $('#trace-event')?.textContent.includes(text));
  await wait('late update in the recorded trace', traceDemo);
  fits('Trace comparison');
  $('[data-trace-step="6"]').click();
  await wait('trace recovery', () => $('#trace-event')?.textContent.includes('Recovery'));
  $('#trace-control').click();
  await wait('clean trace control', () =>
    $('#trace-summary')?.textContent.includes('The control matches at every event'),
  );
  $('#trace-demo').click();
  await wait('restored trace example', traceDemo);
  $('#trace-replay').click();
  await wait('trace inputs in Replay', () => $('#rp-name')?.textContent === 'trace-inputs');

  navigate('devices');
  await wait(
    'display bench',
    () =>
      $('#bench-observed')?.textContent === '0000' &&
      $('#bench-expected')?.textContent === '0008' &&
      document.querySelectorAll('[data-bench-sweep]').length === 14,
  );
  fits('Devices');
  $('[data-bench="next"]').click();
  await wait('recovery to 9', () => $('#bench-observed')?.textContent === '0009');
  $('[data-bench="full"]').click();
  $('[data-bench-sweep="b-on"]').click();
  await wait(
    'valid-looking incorrect readings',
    () => $('.bw-summary dd')?.textContent.replace(/\D/g, '') === '2000',
  );
  $('[data-bench="plausible"]').click();
  await wait(
    '5 appears as 9',
    () => $('#bench-expected').textContent === '0005' && $('#bench-observed').textContent === '0009',
  );
  $('[data-bench="campaign"]').click();
  await wait('70 host comparisons', () =>
    $('#bench-proof').textContent.includes('All 70 simulations match'),
  );
  const select = (selector, value) => {
    const control = $(selector);
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
  };
  navigate('playground');
  await wait('priority inversion', () => $('#pg-inspect')?.textContent.includes('Video runs at P20'));
  fits('Scheduling playground');
  $('[data-pg="after"]').click();
  await wait('inheritance', () => $('#pg-inspect')?.textContent.includes('Logger runs at P30'));
  select('#pg-scenario', 'preemption');
  await wait('task changed', () => $('#pg-results')?.textContent.includes('Sensor'));
  await wait('scheduler study', () => $('[data-pg="tradeoff"]'));
  $('[data-pg="tradeoff"]').click();
  await wait('tradeoff', () => $('#pg-time')?.value === '3');
  navigate('exchange');
  await wait('sample project pack', () => $('#ex-download') && $('[data-kind="twin"]'));
  fits('Exchange');
  $('[data-kind="twin"]').click();
  $('#ex-open-item').click();
  await wait('conveyor', () => $('#twin-wrong')?.textContent === '2');
  fits('Conveyor');
  $('[data-twin="issue"]').click();
  if ($('#twin-seek').value !== '4000') throw Error('First divergence should be at 4 seconds.');
  select('#twin-policy', 'tracked');
  await wait('tracked parcels', () => $('#twin-wrong')?.textContent === '0');
  await wait('sorter study', () => $('#twin-study')?.textContent.includes('845'));
  $('[data-twin="hold"]').click();
  await wait('late parcel held', () => $('#twin-held')?.textContent === '1');
  navigate('exchange');
  await wait('reopen pack', () => $('#ex-remix'));
  await wait('shared pack shelf', () => $('#ex-shelf')?.options.length >= 4);
  select('#ex-shelf', [...$('#ex-shelf').options].find(o => o.textContent.startsWith('First QNX')).value);
  await wait('shared IPC pack', () => $('.ex-banner h2')?.textContent.includes('First QNX'));
  select('#ex-shelf', 'demo');
  $('#ex-remix').click();
  await wait('remix', () => $('#ex-export'));
  fits('Exchange draft');
  navigate('review');
  await wait('QNX hardware sample review', () =>
    $('.rv h1')?.textContent.includes('QNX Raspberry Pi samples') &&
    $('#review-observation')?.textContent.includes('first error'),
  );
  fits('Project review');
  $('[data-run="2"]').click();
  await wait('shared cleanup on the second bus transfer', () =>
    $('#review-observation')?.textContent.includes('shared cleanup'),
  );
  $('#review-audit').click();
  const projectAudit = () =>
    $('#audit-before-summary')?.textContent.includes('89 files') &&
    $('#audit-after-summary')?.textContent.includes('103 files');
  await wait('official QNX sample revisions', projectAudit);
  fits('Project compatibility');
  if (sourceZip) {
    const bytes = Uint8Array.from(atob(sourceZip), char => char.charCodeAt(0));
    for (const side of ['before', 'after']) {
      const input = $('#audit-' + side + '-zip');
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], side + '.zip', { type: 'application/zip' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(side + ' ZIP import', () =>
        $('#audit-' + side + '-name')?.textContent === side + '.zip' &&
        $('#audit-' + side + '-summary')?.textContent === '1 file · 1 finding' &&
        $('#audit-findings code')?.textContent === 'examples/mailbox.c:7',
      );
    }
    await wait('matching ZIP source paths', () => $('[data-filter="kept"]')?.textContent === 'Kept 1');
    $('#audit-project').click();
    await wait('restored project comparison', projectAudit);
  }
  $('#audit-demo').click();
  await wait('dependency comparison', () =>
    $('#audit-dependencies')?.textContent.includes('OpenSSL'),
  );
  fits('Compatibility');
  $('[data-filter="removed"]').click();
  await wait('removed Linux header', () => $('#audit-findings')?.textContent.includes('sys/epoll.h'));
  $('#audit-builder').click();
  await wait(
    'recipe handoff',
    () => $('[data-id="ipc"][aria-pressed="true"]') && $('[data-id="clock"][aria-pressed="true"]'),
  );
  fits('Workflow Builder');
  $('main [data-act="install"]').click();
  await wait('workflow for x86', () => $('#dialog pre')?.textContent.includes('x86_64'));
  select('#target', 'aarch64le');
  await wait('workflow for ARM', () => $('#dialog pre')?.textContent.includes('aarch64le'));
  $('#dialog [data-act="close"]').click();
  navigate('registry');
  await wait('registry', () => $('#cards [data-act="details"]'));
  fits('Registry');
  $('#cards [data-act="details"]').click();
  await wait('recipe dialog', () => $('#dialog [data-act="remix"]'));
  $('#dialog [data-act="remix"]').click();
  await wait('remix recipe', () => $('input[data-field="id"]')?.value.endsWith('-remix'));

  navigate('studio');
  const lab = id => $('button[data-lab="' + id + '"]').click();
  for (const [id, fault, healthy] of [
    ['climate', '30.469', '25.000'],
    ['matrix', '8 LEDs left on', 'All rows off'],
    ['keypad', '55', '5'],
    ['light', '0 lx', '213 lx'],
  ]) {
    if (id !== 'climate') lab(id);
    const reading = () => $('#' + id + '-reading' + (id === 'climate' ? ' .cl-value span' : ''))?.textContent;
    await wait(id + ' fault', () => reading() === fault);
    fits(id + ' fault');
    $('#' + id + '-control').click();
    await wait(id + ' healthy control', () => reading() === healthy);
    fits(id + ' control');
    $('#lab-reset').click();
    await wait(id + ' reset', () => reading() === fault);
    $('#lab-patch').click();
    await wait(id + ' source change and ZIP export', () => {
      const patch = $('#lab-diff')?.textContent || '';
      return $('#lab-patch[aria-expanded="true"]') && $('#lab-code:not([hidden]) #lab-export-change:enabled') &&
        /^(diff --git |--- a\/)/m.test(patch) && patch.includes($('#lab-results a').href.split('/').at(-1));
    });
    fits(id + ' source change');
  }

  lab('compare');
  await wait('recording comparison', () => $('#studio-compare-example'));
  $('#studio-compare-example').click();
  await wait('synthetic climate difference', () =>
    $('#studio-compare-status')?.textContent.includes('Synthetic example · 3 of 4 devices match') &&
    $('#studio-compare details[open] dd')?.textContent === '/flips/4/sample/0' &&
    $('#studio-compare-download:not([hidden])'),
  );
  fits('Hardware lab comparison');
  $('#studio-compare-reset').click();
  await wait('cleared comparison', () =>
    $('#studio-compare-status')?.textContent === '' && !$('#studio-compare details'),
  );

  lab('light');
  await wait('light meter', () => $('#light-control'));
  $('#light-control').click();
  await wait('clean light reading', () => $('#light-reading')?.textContent === '213 lx');
  $('#lab-add').click();
  const deviceDraft = () => $('#ex-export') && $('[data-kind="device"]');
  await wait('device in the Exchange draft', deviceDraft);
  // Clear the remembered reading so only the packed case can restore it.
  navigate('studio');
  await wait('return to the light meter', () => $('#light-reading'));
  $('#lab-reset').click();
  await wait('restored byte swap', () => $('#light-reading')?.textContent === '0 lx');
  navigate('exchange');
  await wait('reopen device draft', deviceDraft);
  $('[data-kind="device"]').click();
  fits('Exchange device case');
  $('#ex-open-item').click();
  await wait('clean light case reopened', () =>
    $('#light-reading')?.textContent === '213 lx' && $('#light-fault')?.value === 'clean',
  );
  fits('Reopened light case');

  navigate('forks');
  const tab = key => $('[data-fq="'+key+'"]').click();
  await wait('warehouse loss', () => $('#fq-find') && $('.fq-fail') && $('.pd-fields') && $('#fq-selector').value==='lost');
  fits('Warehouse restart review');
  tab('checks');
  await wait('replay gate',()=>$('#fq-verdict')?.textContent==='Blocked'&&$('.fq-blocks')?.textContent.includes('lost the legacy scoreboard'));
  fits('Blocked proposal');
  if(!offline){
    $('#fq-run').click();
    await wait('measured comparison',()=>$('#fq-panel .fq-label')?.textContent==='Local run'&&$('#fq-verdict')?.textContent==='Blocked');
  }
  tab('diff');
  $('#fq-swap').click();
  await wait('three events',()=>$('#fq-selector')?.value==='kept'&&$('.fq-fail'));
  $('#fq-swap').click();
  await wait('keep both tests',()=>$('#fq-selector')?.value==='added'&&$('.fq-pass')&&$('[data-change="added"]'));
  fits('Retained coverage');
  tab('notes');
  await wait('review comments',()=>$('#note-submit'));
  $('#note-reviewer').value='Fixture reviewer';
  $('#note-body').value='Please compare both display outputs.';
  $('#note-submit').click();
  await wait('comment added',()=>$('.rn-threads')?.textContent.includes('both display outputs'));
  fits('Change discussion');
  tab('merge');
  await wait('conflict-free merge',()=>$('#fq-open-merged')&&$('#fq-merged')?.textContent.includes('5 inputs'));
  fits('Three-way merge');
  $('#fq-open-merged').click();
  await wait('proposed changes in Exchange',()=>$('#ex-fork')&&document.querySelectorAll('[data-ex-item]').length===5);
  $('#ex-fork').click();
  await wait('fork exchange',()=>$('#fq-input')&&!$('#fq-json'));
  $('#fq-search-tests').click();
  await wait('find example fault',()=>$('#fq-use-0'));
  fits('Counterexamples');
  $('#fq-use-0').click();
  await wait('changed input',()=>$('#fq-delta')?.textContent==='1 changed input');
  $('#fq-author').value='Test contributor';
  $('#fq-author').dispatchEvent(new Event('input',{bubbles:true}));
  $('#fq-create').click();
  await wait('fork created',()=>$('#fq-save')&&$('.pd-fields'));
  fits('Forked request');
  select('#fq-selector','lost');
  await wait('warehouse study link',()=>$('#fq-find') && $('[data-fq="stress"]'));
  tab('stress');
  await wait('warehouse sweep',()=>$('#sn-create')&&$('[data-sn-value="5"]'));
  fits('400 single edits');
  $('#sn-create').click();
  await wait('matched original recording',()=>$('#fq-selector')?.value==='silent' && $('.fq-fail'));
  select('#fq-selector','deadline');
  await wait('model review caveat',()=>$('.fq-context')?.textContent.includes('Review model')&&$('.pd-metrics')?.textContent.includes('Encoder'));
  tab('stress');
  await wait('reopen sweep',()=>$('#sn-create'));
  $('[data-sn-event="2"]').click();
  await wait('second event',()=>!$('[data-sn-value="9"]')?.disabled);
  $('[data-sn-value="9"]').click();
  $('#sn-create').click();
  await wait('sweep proposal',()=>$('.pd-fields')&&$('#fq-save'));
  select('#fq-selector','lost');
  await wait('return to original example',()=>$('#fq-find')&&$('#fq-selector')?.value==='lost');
  $('#fq-find').click();
  await wait('find hidden bug',()=>$('#fq-use-0')&&!$('#fq-json'));
  fits('New replay fork');
  $('#fq-use-0').click();
  await wait('replay edit applied',()=>$('#fq-edit-status')?.textContent.includes('Applied'));
  const reason=$('#fq-summary');
  reason.value='Review my hand-written reason';
  reason.dispatchEvent(new Event('input',{bubbles:true}));
  $('#fq-undo').click();
  await wait('undo preserves typed summary',()=>$('#fq-undo')?.disabled&&$('#fq-summary')?.value==='Review my hand-written reason');
  $('#fq-browse').click();
  await wait('fork shelf',()=>$('#fq-search')&&$('#fq-shelf button'));
  fits('Project shelf');
  const hardware=[...document.querySelectorAll('.fq-card')].find(c=>c.textContent.includes('When a device reports success'));
  hardware.querySelector('button').click();
  await wait('fork from shelf',()=>$('#fq-input')&&$('#fq-panel h2')?.textContent.includes('device reports success')&&!$('#fq-json')&&!$('.fq-context'));

}

async function smoke(browser, url, offline, mobile) {
  // Chrome DevTools Protocol uses NUL-delimited JSON over two private pipes.
  const [, , , send, receive] = browser.stdio;
  const pending = new Map();
  const errors = [];
  let id = 0,
    buffer = '',
    sessionId;
  const loaded = Promise.withResolvers();
  function command(method, params = {}) {
    const request = Promise.withResolvers();
    pending.set(++id, request);
    send.write(JSON.stringify({ id, sessionId, method, params }) + '\0');
    return request.promise;
  }
  receive.setEncoding('utf8').on('data', (chunk) => {
    const messages = (buffer + chunk).split('\0');
    buffer = messages.pop();
    for (const text of messages) {
      const msg = JSON.parse(text);
      const request = pending.get(msg.id);
      if (request) {
        pending.delete(msg.id);
        if (msg.error) request.reject(Error(msg.error.message));
        else request.resolve(msg.result);
      } else if (msg.sessionId === sessionId) {
        const p = msg.params;
        if (msg.method === 'Page.loadEventFired') loaded.resolve();
        if (msg.method === 'Runtime.exceptionThrown')
          errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
        if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error')
          errors.push(JSON.stringify(p.args));
        if (msg.method === 'Log.entryAdded' && p.entry.level === 'error') errors.push(p.entry.text);
      }
    }
  });
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await command('Target.attachToTarget', { targetId, flatten: true }));
  for (const domain of ['Log', 'Runtime', 'Page']) await command(domain + '.enable');
  await command('Emulation.setDeviceMetricsOverride', {
    width: mobile ? 390 : 1366,
    height: mobile ? 844 : 900,
    deviceScaleFactor: 1,
    mobile,
  });
  const nav = await command('Page.navigate', { url });
  if (nav.errorText) throw Error(nav.errorText);
  await loaded.promise;
  const result = await command('Runtime.evaluate', {
    expression: '(' + exercise.toString() + ')(...' + JSON.stringify([offline, sourceZip, offline && !mobile]) + ')',
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) errors.push(result.result.description || result.exceptionDetails.text);
  if (errors.length) throw Error(errors.join('\n'));
}

const sourceZip = execFileSync('git', [
  'archive', '--format=zip', '--prefix=hub-main/', 'HEAD', 'examples/mailbox.c',
], { encoding: 'base64' });
const offline = process.argv.includes('--offline');
const mobile = process.argv.includes('--mobile') || (offline && !process.argv.includes('--desktop'));
// Mobile opens the overview. Desktop starts in the Hardware lab.
const html = offline && execFileSync(process.execPath, ['scripts/demo.mjs', ...(mobile ? [] : ['--studio'])], { maxBuffer: 16 * 1024 * 1024 });
const dir = mkdtempSync(join(tmpdir(), 'hub-smoke-'));
const server = offline
  ? createServer((req, res) => {
      res.writeHead(req.url === '/' ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(req.url === '/' ? html : '');
    })
  : hubServer({ data: join(dir, 'data') });
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  browser = spawn(
    process.env.CHROME_BIN || 'google-chrome',
    [
      '--headless',
      '--no-first-run',
      '--disable-background-networking',
      '--remote-debugging-pipe',
      '--user-data-dir=' + join(dir, 'profile'),
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] },
  );
  let log = '';
  browser.stderr.on('data', (chunk) => {
    log = (log + chunk).slice(-1800);
  });
  const failed = new Promise((_, reject) => {
    for (const stream of [browser, browser.stdio[3], browser.stdio[4]]) stream.on('error', reject);
    browser.on('exit', (code) => reject(Error('Chrome exited ' + code + '\n' + log)));
    AbortSignal.timeout(100_000).onabort = () => reject(Error('Chrome timed out\n' + log));
  });
  const url = 'http://127.0.0.1:' + server.address().port + (offline ? '/' : '/#replay');
  await Promise.race([failed, smoke(browser, url, offline, mobile)]);
  console.log(
    'Chrome passed overview, Git history, replay ZIP, Casebook, build logs, results, traces, displays, scheduling, Exchange, conveyor, project review, source ZIP comparison, workflow installation, Hardware lab, change review and 400 replay edits in ' +
      (offline ? 'the standalone app' : 'the live Hub with C execution') +
      (mobile ? ' at 390px.' : ' at 1366px.'),
  );
} finally {
  server.close();
  server.closeAllConnections();
  if (browser?.pid && browser.exitCode === null && !browser.signalCode) {
    const closed = once(browser, 'exit');
    browser.kill();
    const timer = setTimeout(() => browser.kill('SIGKILL'), 3500);
    await closed;
    clearTimeout(timer);
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
