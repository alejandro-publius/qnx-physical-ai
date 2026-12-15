document.addEventListener('DOMContentLoaded', function guidedTour() {
  'use strict';
  // The offline file reloads itself to switch tools. Pass only playback mode
  // through those links. Ordinary tool and project deep links stay unguided.
  const query = new URLSearchParams(location.search);
  const mode = query.get('tour');
  const tool = query.get('tool');
  const direct = !location.search && (!location.hash || location.hash === '#home');
  const intoReview = tool === 'review' && location.hash === '#impact';
  const intoLibrary = tool === 'workspace' && location.hash === '#home';
  if (!direct && (!(intoReview || intoLibrary) || !['play','pause'].includes(mode))) return;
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
  let running = !document.hidden && (mode ? mode === 'play' : !reduce);
  let index = -1, busy = false, timer, marked;
  const ended = () => events.signal.aborted;
  const intro = '.home-actions a[href="#registry"]';
  const result = '#example-projects a[href="#project/raspberry-pi"]';
  const review = '.sample-review a[href="?tool=review#impact"]';
  const home = 'header a.brand[href="?tool=workspace#home"]';
  const libraries = '.library-jump a[href="#libraries"]';
  const totals = '#ipTotals';
  const decision = '#ipDecision';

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
  function cross(s) {
    const link = $(s);
    if (!available(s) || link.target || link.pathname !== location.pathname || link.protocol !== location.protocol || link.host !== location.host) throw Error('Unexpected link');
    const original = link.getAttribute('href');
    const newHref = original.replace('#', running ? '&tour=play#' : '&tour=pause#');
    link.setAttribute('href', newHref);
    try { link.click(); } finally { link.setAttribute('href', original); }
  }
  function picked(key) {
    return available('#ipNext') && $('#ipCases [data-case="' + key + '"]')?.getAttribute('aria-pressed') === 'true';
  }
  async function patch(key) {
    // Select the named patch in the built-in picker. The primary button
    // changes into a download on the final result, so never activate it.
    if (!$('#ipPicker').open) press('#ipPicker > summary');
    if (!$('#ipPicker').open) throw Error('Picker was closed');
    press('#ipCases [data-case="' + key + '"]');
    await waitFor(() => picked(key));
  }
  const enter = async (from, to) => {
    press(from);
    await waitFor(() => available(to));
  };
  const steps = [
    ['Take the tour', 'Follow a Raspberry Pi fix from discovery to a recorded QNX test. Exit at any time to explore.', intro, 6000],
    ['Explore the marketplace', 'Find sample projects, workflows and library checks in one place.', '#search', 4500,
      () => enter(intro, '#search')],
    ['Find Raspberry Pi', 'The search points to the hardware samples and their shared I²C code.', result, 4700,
      async () => {
        const input = $('#search');
        input.value = 'Raspberry Pi';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        await waitFor(() => available(result));
      }],
    ['Open the hardware samples', 'Seven C programs share one library. What happens if the I²C service stops during cleanup?', review, 5900,
      () => enter(result, review)],
    ['Inspect pull request #13', 'Three programs report the error. All seven keep the lock, so the test skips the next read.', totals, 6800],
    ['Combine both library fixes', 'The probe reads 73 after all seven programs. Four programs still hide the cleanup error.', totals, 6000,
      () => patch(33)],
    ['Fix the four callers', 'All seven now report the error. The probe still reads 73. Only one of the 64 patch combinations passed both checks for every program.', totals, 7200,
      () => patch(63)],
    ['Change the sensor code', 'The SHT3x source changed. The archive still covers six builds. The seventh needs a new QNX run.', decision, 6200,
      () => patch('sensor')],
    ['Compare the Mac test', 'All seven passed on the Mac. The changed sensor still needs a result from QNX.', decision, 5500,
      () => enter('#ipMac', '#ipMac[aria-pressed="true"]')],
    ['Check the QNX guest', 'A separate QNX 8 run in x86_64 QEMU passed all seven programs and matched four controls using simulated I²C.', decision, 7100,
      () => enter('#ipQnx', '#ipQnx[aria-pressed="true"]')],
    ['Share a reproducible test', 'The test kit includes the patch, results and file hashes. Exit here to download it yourself.', '#ipRunExport', 6500,
      async () => {
        if (!$('#ipRunPanel').open) press('#ipRunPanel > summary');
        await waitFor(() => $('#ipRunPanel').open && available('#ipRunExport'));
      }],
    ['Explore libraries', 'Compare the available QNX packages with the versions developers actually tested.', libraries, 4700],
    ['Check the tested versions', 'The package list and the test results cover different QNX releases. Open the results to see the exact target.', '.port-compare', 6000,
      () => enter(libraries, '#port-batch-open')],
    ['Four libraries, twelve cases', 'All 12 cases matched the Mac recordings on QNX 8.0.0 in x86_64 QEMU. Exit to inspect the results.', '#batch-status', 0,
      async () => {
        await enter('#port-batch-open', '#dialog[open] #batch-status');
        const dialog = $('#dialog');
        host.setAttribute('data-modal', '');
        dialog.append(host);
        dialog.addEventListener('close', () => exit(false), {once:true, signal:events.signal});
        await waitFor(() => document.querySelectorAll('#batch-rows tr[data-state="matched"]').length === 5);
      }]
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
    :host([data-modal]){position:sticky;bottom:0;height:auto;z-index:8}
    :host([data-modal]) section{position:static;border-radius:0;box-shadow:none}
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
  style.textContent = '[data-hub-tour-mark]{outline:3px solid #2759e2!important;outline-offset:4px;border-radius:6px}';
  function position() {
    if (!host.isConnected || !marked?.isConnected) return;
    if (host.hasAttribute('data-modal')) {
      marked.scrollIntoView({block:'center',behavior:'instant'});
      return;
    }
    const dock = panel.getBoundingClientRect();
    host.style.setProperty('--reserve', Math.ceil(dock.height + 40) + 'px');
    const target = marked.getBoundingClientRect();
    const top = 83, bottom = dock.top - 24;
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
      const target = $('#dialog[open] #batch-target') || (marked?.isConnected && marked.matches('button,a,input') ? marked : null) ||
        $('#ipNext:not(:disabled)') || $('#port-batch-open') || $('main');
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
      if (index === 3 || index === 10) {
        cross(index === 3 ? review : home);
        timer = setTimeout(halt, 10000);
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
    // Allow the review to finish its clean snapshot for standalone exports.
    if (intoReview) await waitFor(() => picked(1) && available(home));
    else await waitFor(() => available(intoLibrary ? libraries : intro));
    if (ended()) return;
    document.head.append(style);
    document.body.append(host);
    observer?.observe(panel);
    // Keep a subsequent reload or a copied tool link independent of the tour.
    if (mode) {
      const clean = new URL(location.href);
      clean.searchParams.delete('tour');
      try { history.replaceState(history.state, '', clean.href); } catch { /* A file URL may restrict history edits. */ }
    }
    show(intoReview ? 4 : intoLibrary ? 11 : 0, mode === 'pause' ? 'next' : 'toggle');
  }
  start().catch(halt);
}, {once:true});
