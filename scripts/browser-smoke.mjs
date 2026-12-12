// Run with Node 24 and Chrome. A fresh profile and data folder isolate each run.
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hubServer } from '../lib/server.mjs';

// Runs inside the page. Wait for observable results rather than compiler timing.
async function exercise(offline) {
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
      throw Error(page + ' overflows the viewport.');
  };
  if (!offline) navigate('compare');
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
  $('[data-act="rp-store"]').click();
  await wait('new casebook draft', () => $('#cb-events')?.value.trim().split('\n').length === 3);
  $('#cb-id').value = 'workflow-smoke';
  $('#cb-save').click();
  await wait('casebook save', () => !$('#cb-save') && $('#cb-open'));
  fits('Casebook');
  $('#cb-open').click();
  await wait('saved case reopened', () => $('#rp-name')?.textContent === 'workflow-smoke');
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
}

async function smoke(browser, url, offline) {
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
    width: offline ? 390 : 1366,
    height: offline ? 844 : 900,
    deviceScaleFactor: 1,
    mobile: offline,
  });
  const nav = await command('Page.navigate', { url });
  if (nav.errorText) throw Error(nav.errorText);
  await loaded.promise;
  const result = await command('Runtime.evaluate', {
    expression: '(' + exercise.toString() + ')(' + offline + ')',
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) errors.push(result.result.description || result.exceptionDetails.text);
  if (errors.length) throw Error(errors.join('\n'));
}

const dir = mkdtempSync(join(tmpdir(), 'hub-smoke-'));
const offline = process.argv.includes('--offline');
const html = offline && execFileSync(process.execPath, ['scripts/demo.mjs']);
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
  await Promise.race([failed, smoke(browser, url, offline)]);
  console.log(
    'Chrome passed Git history, reduced replay, Casebook and Devices in ' +
      (offline ? 'the standalone mobile layout.' : 'the live Hub with C execution.'),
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
