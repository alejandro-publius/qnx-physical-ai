document.addEventListener('DOMContentLoaded', function guidedTour() {
  'use strict';
  // Deep links and ordinary offline browsing never start the tour.
  if (location.search || (location.hash && location.hash!=='#home')) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = s => document.querySelector(s);
  const delay = n => new Promise(resolve => setTimeout(resolve, n));
  const host = document.createElement('aside');
  host.id = 'hub-tour';
  host.setAttribute('aria-label', 'QNX Hub guided tour');
  const view = host.attachShadow({mode:'open'});
  const item = id => view.getElementById(id);
  const events = new AbortController();
  const options = {capture:true, signal:events.signal};
  let running = !document.hidden && !reduce;
  let index = -1, busy = false, timer, marked;
  const ended = () => events.signal.aborted;
  const intro = '#featured-project';
  const field = '.fields a[href="#industry/industrial-automation"]';
  const reports = '.field-source a[href*="type=Issues"]';
  const issue = '#example-projects a[href="#reference/cleanup"]';

  // Each step waits for the real page to update. A missing or disabled
  // control always stops the tour. No action invokes a download handler.
  async function waitFor(test) {
    for (let i = 0; i < 400; i++) {
      if (ended()) throw Error('Stopped');
      if (test()) return;
      await delay(30);
    }
    throw Error('View unavailable');
  }
  function available(s) {
    const el = $(s);
    return el && !el.closest('[hidden],[inert],:disabled,dialog:not([open])') && !el.hasAttribute('download');
  }
  function press(s) {
    if (ended() || !available(s)) throw Error('Control unavailable');
    $(s).click();
  }
  const repair = id => '[data-repair="' + id + '"]';
  const enter = async (from, to) => {
    const previous = $(from);
    press(from);
    await waitFor(() => !previous.isConnected && available(to));
  };
  async function change(id,after) {
    // These are all in-memory comparisons. There is deliberately no step
    // for saving a version, opening a file or downloading a kit.
    if (!['case-0','case-1','one','equal','swap','all','sensor','host','guest','review'].includes(id))
      throw Error('Unknown comparison');
    const prior = $('.rp-grid');
    press(repair(id));
    await waitFor(() => !prior.isConnected && $('#repair[aria-busy="false"]') && available(after));
  }
  const steps = [
    ['You inherited a factory display', 'The device service stopped. The display program told its supervisor everything was fine. QNX Hub lets you trace that mistake and give the next engineer a test for it.', intro, 8500],
    ['Follow the display code', 'This map can float beside VS Code and follow the file you open. The values come from QNX 8 runs with a simulated bus. Exit 0 means success, even here with the service stopped.', '.pm-panel', 8400,
      () => enter('.pm-home','.pm-node.n0')],
    ['Follow the shared library', 'Both programs use the same I²C library. It returned zero when the service failed to close the connection. What else depends on this file?', '.pm-diagram', 6400,
      async () => press('.pm-node.n2')],
    ['Seven programs depend on it', 'Read across the LCD row. With just the library fixed, the display still reports success. Four programs need their own fix to report the error.', '.pm-callers', 7800,
      async () => press('.pm-steps [data-map="impact"]')],
    ['What changes after the fix?', 'The library now returns −4. The display and the light sensor both exit 1, so the supervisor can react. Let’s find the line that made the difference.', '.pm-panel', 7600,
      async () => { press('.pm-steps [data-map="impact"]'); press('[data-map="side-1"]'); }],
    ['Find the original report', 'Start in Industrial automation to trace the failure back to a proposed change in QNX’s sample code.', field, 5100,
      async () => { location.hash='home'; await waitFor(()=>available(field)); }],
    ['Find the reported problem', 'These links lead to public software issues and proposed changes. A service can stop while a display program is using it.', reports, 6200,
      () => enter(field,reports)],
    ['Check the proposal', 'Pull request 13 makes the library return an error when a connection fails to close. Will the display program pass that error on?', issue, 7000,
      () => enter(reports,issue)],
    ['Inspect the project', 'Two proposed changes affect the same library. The test uses the actual sample code on QNX 8 in a virtual machine. The bus is simulated.', '.rp-scope', 7800,
      async () => {
        await enter(issue,'.related-test');
        await enter('.related-test','#repair[aria-busy="false"] .rp-trace');
      }],
    ['First, close normally', 'The device service stays up. The library returns zero and the display program exits successfully. That is the result we need to preserve.', '.rp-trace', 6600,
      () => change('case-0','.rp-trace')],
    ['Stop the service before close', 'QNX rejects the old handle. The library returns an error, but the program exits zero. A separate test reads 73 from the replacement service.', '.rp-trace', 8500,
      () => change('case-1',repair('one'))],
    ['Fix the display program', 'Line 66 now checks the result. The supervisor sees exit 1 on failure. Three other programs still ignore the same error.', '.rp-source', 7200,
      () => change('one',repair('equal'))],
    ['Would you accept six passes?', 'The display, temperature sensor and controller have been fixed. The light sensor still misses the error.', '.rp-comparison', 6400,
      () => change('equal',repair('swap'))],
    ['The total hid a regression', 'This version also passes six. It fixed the light sensor and lost the display repair. The two versions need different changes.', '.rp-comparison', 7400,
      () => change('swap',repair('all'))],
    ['Keep both repairs', 'All seven programs now report the error and still close normally when the service stays up. The test can also read again.', '.rp-total', 6600,
      () => change('all',repair('sensor'))],
    ['A developer edits the sensor', 'The changed program passes on a Mac. Its old QNX result no longer applies. The other six builds still match.', '#rp-sensor', 7200,
      async () => {
        await change('sensor',repair('host'));
        await change('host',repair('guest'));
      }],
    ['Check the matching QNX run', 'A separate QNX guest tested these exact files. All seven programs passed, and the four control cases gave the expected results.', '#rp-sensor', 7000,
      () => change('guest',repair('review'))],
    ['Hand the fix to the next developer', 'Exit the tour to download the kit. A maintainer can open it in another copy of Hub, check the patch and decide whether to keep it. No change has been saved.', '#rp-return', 0,
      () => change('review',repair('accept'))]
  ];
  view.innerHTML = `<style>
    :host{all:initial;display:block;height:var(--reserve,135px);flex:none}
    *{box-sizing:border-box}
    section{position:fixed;inset:auto 14px max(14px,env(safe-area-inset-bottom));margin:auto;max-width:970px;z-index:2147483630;
      border:1px solid #324361;border-radius:15px;background:#10203a;box-shadow:0 12px 45px #0d183338,0 2px 7px #0b162322;
      color:#fff;font:15px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;overflow:hidden;isolation:isolate}
    .line{height:3px;background:#334768}
    #bar{height:100%;background:#78e1ca}
    .content{display:flex;align-items:center;gap:18px;padding:15px 20px 16px;max-height:52dvh;overflow:auto}
    .copy{flex:1;min-width:0;overflow-wrap:anywhere}
    .meta{font-size:11px;font-weight:650;color:#87e4d4;text-transform:uppercase;letter-spacing:.105em;font-variant-numeric:tabular-nums}
    b{display:block;letter-spacing:-.018em;font-size:18px;line-height:1.23;margin:3px 0}
    p{margin:0;color:#e3ebfb;max-width:70ch;font-size:14px}
    nav,button{display:flex;align-items:center;gap:8px}
    button{justify-content:center;white-space:nowrap;background:#203556;color:#fff;cursor:pointer;border:1px solid #587095;
      min-height:40px;padding:8px 13px;border-radius:8px;font:600 14px/1.25 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
    button[hidden]{display:none}
    button:focus-visible{outline:3px solid #8bead7;outline-offset:3px}
    button:hover{background:#324c76}
    #next{color:#10203a;background:#fff;border-color:#fff}
    #next:hover{background:#e7efff}
    #exit{border-color:transparent;background:none;padding-inline:7px;color:#ebf1ff}
    #exit:hover{text-decoration:underline;text-underline-offset:4px}
    [aria-disabled=true]{opacity:.7;cursor:wait}
    @media(max-width:740px){
      .content{display:grid;gap:11px;padding:13px 16px}
      section{inset-inline:8px;bottom:max(8px,env(safe-area-inset-bottom))}
      b{font-size:17px}
      p{font-size:13px}
      nav{flex-wrap:wrap}
      #exit{margin-left:auto}
      button{min-height:42px;padding-inline:11px}
    }
    @media(max-height:460px){
      section{inset-inline:4px;bottom:3px}
      .content{display:flex;gap:8px;padding:9px 11px;flex-wrap:wrap}
      .copy{min-width:min(255px,100%)}
      b{display:inline;font-size:14px}
      .meta{display:inline;margin-right:7px}
      p{font-size:12px}
    }
    @media(forced-colors:active){section,button{border:1px solid CanvasText}button:focus-visible{outline-color:Highlight}}
  </style>
  <section>
    <div class="line" aria-hidden="true"><div id="bar"></div></div>
    <div class="content">
      <div class="copy" role="status" aria-live="polite" aria-atomic="true">
        <div class="meta" id="number"></div><b id="heading"></b><p id="caption"></p>
      </div>
      <nav aria-label="Tour controls">
        <button id="toggle" type="button">Pause</button>
        <button id="next" type="button">Next <span aria-hidden="true">→</span></button>
        <button id="exit" type="button" title="Exit tour (Esc)" aria-keyshortcuts="Escape">Exit tour</button>
      </nav>
    </div>
  </section>`;
  const panel = view.querySelector('section');
  const style = document.createElement('style');
  style.textContent = `[data-hub-tour-mark]{outline:3px solid #2759e2!important;outline-offset:4px;border-radius:6px}
    @media(min-width:861px) and (max-height:780px){
      .project-map .pm-intro p,.project-map .pm-kicker{display:none}
      .project-map .pm-intro{margin:6px 0 9px}
      .project-map .pm-intro h1{font-size:21px}
    }`;
  function position() {
    if (!host.isConnected || !marked?.isConnected) return;
    const dock = panel.getBoundingClientRect();
    host.style.setProperty('--reserve', Math.ceil(dock.height + 40) + 'px');
    let target = marked.getBoundingClientRect();
    const mast = $('header.mast')?.getBoundingClientRect();
    const top = Math.max(12,(mast?.bottom || 68)+11), bottom = dock.top - 15;
    // Keep the question and the entire map together when both fit. The
    // marker can move inside the map without shifting the surrounding page.
    const map = marked.closest('.pm-panel');
    if (map) {
      const full = map.getBoundingClientRect();
      const title = $('.pm-title').getBoundingClientRect();
      if (full.bottom-title.top <= bottom-top)
        target = {top:title.top,bottom:full.bottom,height:full.bottom-title.top};
      else if (full.height <= bottom-top) target = full;
    }
    if (target.top < top || target.bottom > bottom) {
      const y = top + Math.max(0, (bottom - top - target.height) * .48);
      window.scrollBy({top:target.top - y,behavior:'instant'});
    }
  }
  const observer = window.ResizeObserver && new ResizeObserver(position);
  function exit(focus = true) {
    events.abort();
    clearTimeout(timer);
    observer?.disconnect();
    marked?.removeAttribute('data-hub-tour-mark');
    host.remove();
    style.remove();
    if (focus) {
      const target = marked?.isConnected && marked.matches('button,a,input') ? marked :
        $(repair('kit')) || $(repair('one')) || $('.review-link') || $('main');
      target?.focus();
    }
  }
  function schedule() {
    clearTimeout(timer);
    item('toggle').textContent = running ? 'Pause' : 'Play';
    if (running && !busy && !ended() && steps[index]?.[3]) timer = setTimeout(advance, steps[index][3]);
  }
  function show(i, focus = 'toggle') {
    if (ended()) return;
    const [title, caption, selector, ms] = steps[i];
    index = i;
    busy = false;
    const last = !ms;
    if (last) running = false;
    item('number').textContent = 'Hub tour  ·  ' + String(i+1).padStart(2,'0') + ' / ' + steps.length;
    item('bar').style.width = (100*(i+1)/steps.length) + '%';
    item('heading').textContent = title;
    item('caption').textContent = caption;
    item('next').removeAttribute('aria-disabled');
    item('toggle').hidden = last;
    if (last) item('next').textContent = 'Replay';
    marked?.removeAttribute('data-hub-tour-mark');
    marked = $(selector);
    if (!available(selector)) throw Error('Evidence unavailable');
    marked.setAttribute('data-hub-tour-mark','');
    item(last ? 'exit' : focus).focus({preventScroll:true});
    position();
    schedule();
  }
  function halt() {
    if (ended()) return;
    running = false;
    busy = false;
    clearTimeout(timer);
    item('heading').textContent = 'The next view is unavailable';
    item('caption').textContent = 'Exit the tour to keep exploring this page.';
    item('toggle').hidden = item('next').hidden = true;
    item('exit').focus({preventScroll:true});
  }
  async function advance() {
    if (ended() || busy) return;
    clearTimeout(timer);
    busy = true;
    const focus = view.activeElement?.id || 'toggle';
    item('next').setAttribute('aria-disabled','true');
    try {
      if (index === steps.length - 1) {
        const file = new URL(location.href);
        file.search = file.hash = '';
        location.assign(file.href);
        return;
      }
      await steps[index+1][4]();
      show(index+1, focus);
    } catch { halt(); }
  }
  item('toggle').onclick = () => { running = !running; schedule(); };
  item('exit').onclick = () => exit();
  item('next').onclick = advance;
  host.addEventListener('click', e => e.stopPropagation());
  function outside(e) {
    if (!e.isTrusted || e.composedPath().includes(host)) return;
    // Pause on press and remove the dock on click, so a pointer target
    // cannot move underneath the user's finger before release.
    if (e.type === 'pointerdown') {
      running = false;
      schedule();
    } else exit(false);
  }
  document.addEventListener('pointerdown', outside, options);
  document.addEventListener('click', outside, options);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      exit();
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      outside(e);
    }
  }, options);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && running) { running = false; schedule(); }
  }, options);
  window.addEventListener('pagehide', () => exit(false), options);
  window.addEventListener('hashchange', () => {
    // Back/forward should never cause the tour to act on a different project.
    if (!busy && index !== -1 && !marked?.isConnected) exit(false);
  }, options);
  window.addEventListener('resize', position, options);
  async function start() {
    await waitFor(() => available(intro) && available(field));
    if (ended()) return;
    document.head.append(style);
    document.body.append(host);
    observer?.observe(panel);
    show(0);
  }
  start().catch(halt);
}, {once:true});
