// Run with Node 24 and Chrome. A fresh profile and data folder isolate each run.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hubServer } from '../lib/server.mjs';

// Runs inside the page. Wait for observable results rather than compiler timing.
async function exercise() {
  const $ = selector => document.querySelector(selector);
  const wait = (description, ready) => new Promise((resolve, reject) => {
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
    observer.observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
    check();
  });

  const run = () => $('[data-act="rp-run"]');
  const measured = () => $('#rp-source')?.textContent.includes('Local C');
  for (const name of ['scoreboard', 'platform']) {
    if (name === 'platform') {
      const select = $('#rp-consumer');
      select.value = name;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await wait(name + ' ready', () => $('#rp-consumer')?.value === name && run() && !run().disabled && !measured());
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
  await wait('four-digit recording', () => $('#rp-sample .rp-bad .rp-sr')?.textContent === '0000'
    && $('#rp-sample').textContent.includes('0008') && $('#rp-sample').textContent.includes('0009'));
  $('#dialog [data-act="close"]').click();
  $('#nav a[href="#runs"]').click();
  await wait('two saved comparisons', () => document.querySelectorAll('[data-act="rp-open"]').length === 2);
  $('#nav a[href="#registry"]').click();
  await wait('workflow catalog', () => $('#cards [data-act="details"]'));
}

async function smoke(browser, url) {
  // Chrome DevTools Protocol uses NUL-delimited JSON over two private pipes.
  const [, , , send, receive] = browser.stdio;
  const pending = new Map();
  const errors = [];
  let id = 0, buffer = '', sessionId;
  const loaded = Promise.withResolvers();
  function command(method, params = {}) {
    const request = Promise.withResolvers();
    pending.set(++id, request);
    send.write(JSON.stringify({ id, sessionId, method, params }) + '\0');
    return request.promise;
  }
  receive.setEncoding('utf8').on('data', chunk => {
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
        if (msg.method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
        if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(JSON.stringify(p.args));
        if (msg.method === 'Log.entryAdded' && p.entry.level === 'error') errors.push(p.entry.text);
      }
    }
  });
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await command('Target.attachToTarget', { targetId, flatten: true }));
  for (const domain of ['Log', 'Runtime', 'Page']) await command(domain + '.enable');
  const nav = await command('Page.navigate', { url });
  if (nav.errorText) throw Error(nav.errorText);
  await loaded.promise;
  const result = await command('Runtime.evaluate', {
    expression: '(' + exercise.toString() + ')()', awaitPromise: true, returnByValue: true,
  });
  if (result.exceptionDetails) errors.push(result.result.description || result.exceptionDetails.text);
  if (errors.length) throw Error(errors.join('\n'));
}

const dir = mkdtempSync(join(tmpdir(), 'hub-smoke-'));
const server = hubServer({ data: join(dir, 'data') });
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  browser = spawn(process.env.CHROME_BIN || 'google-chrome', [
    '--headless', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-pipe', '--user-data-dir=' + join(dir, 'profile'), 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let log = '';
  browser.stderr.on('data', chunk => { log = (log + chunk).slice(-1800); });
  const failed = new Promise((_, reject) => {
    for (const stream of [browser, browser.stdio[3], browser.stdio[4]]) stream.on('error', reject);
    browser.on('exit', code => reject(Error('Chrome exited ' + code + '\n' + log)));
    AbortSignal.timeout(100_000).onabort = () => reject(Error('Chrome timed out\n' + log));
  });
  await Promise.race([failed, smoke(browser, 'http://127.0.0.1:' + server.address().port + '/#replay')]);
  console.log('Chrome passed both C displays, replay history and registry navigation.');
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
