// From the repository root with jsdom available: node scripts/review-nav-dom.cjs
// Exercise the visible path, including focus, without dispatching clicks on
// controls behind a closed disclosure or another view.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {page,network} = require('./regression-dom.cjs');

async function main() {
  const p = await page(readFileSync('QNX-Hub-Review.html','utf8'));
  const {d,w,until,el} = p;
  const $ = selector => {
    const node = d.querySelector(selector);
    assert(node,selector);
    return node;
  };
  function available(node) {
    if (node.matches(':disabled') || node.closest('[hidden], [inert]')) return false;
    for (let parent=node.parentElement; parent; parent=parent.parentElement) {
      if (parent.matches('details:not([open])') && !parent.querySelector(':scope > summary').contains(node)) return false;
    }
    return true;
  }
  function click(selector) {
    const node = $(selector);
    assert(available(node),'Unreachable control '+selector);
    node.focus();
    node.click();
  }
  const press = key => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  const ready = () => until(()=>available(el('ipNext')));
  const selected = label => assert.equal(el('ipSelection').textContent,label);
  async function switchTo(hash) {
    click('#viewPicker > summary');
    const link = $('#tabs a[href="#'+hash+'"]');
    assert(available(link));
    // The shared test harness mocks anchor navigation and downloaded links.
    link.focus();
    link.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
    w.location.hash=hash;
    await until(()=>$('#tabs [aria-current="page"]').hash==='#'+hash);
    assert(!el('viewPicker').open);
    assert.equal(d.querySelectorAll('main:not([hidden])').length,1);
  }
  try {
    await ready();
    selected('Pull request #13');
    assert.equal(el('ipChange').querySelector('.added').textContent.trim(),'+    return status;');
    assert(!available(el('ipCases').firstElementChild));
    for (const id of ['ipDelta','ipNote','ipRunOpen','ipFieldNext','ipPickFolder','ipMotorToggle','ipMac','ipQnx'])
      assert(!available(el(id)),id+' should be contextual');
    click('#viewPicker > summary');
    press('ArrowDown');
    assert.equal(d.activeElement.hash,'#impact');
    press('ArrowUp');
    assert.equal(d.activeElement.hash,'#pulses');
    press('Escape');
    assert.equal(d.activeElement,$('#viewPicker > summary'));
    assert(!el('viewPicker').open);
    click('#ipExport > summary');
    assert(available(el('ipDelta')));
    const exportLink = el('ipNote');
    click('#ipNote');
    assert(!available(exportLink));
    assert.match(await p.blob().text(),/QNX Hub · PR #13/);
    click('#ipPicker > summary');
    click('#ipCases [data-case="33"]');
    await ready(); selected('Both library fixes');
    assert(!el('ipPicker').open);
    click('#ipNext'); await ready(); selected('Library and caller fixes');
    assert(el('ipChange').textContent.includes('if (smbus_cleanup(BUS)) return 1;'));
    click('#ipExport > summary'); assert(!available(el('ipDelta')));
    el('ipTitle').click();assert(!el('ipExport').open);
    click('#ipMoreMotor');await until(()=>w.location.hash==='#motor'&&d.activeElement.id==='ipMotorTitle');
    assert(available(el('ipMotorToggle')));
    assert(!available(el('ipNext')));
    click('#ipBack');await until(()=>w.location.hash==='#impact');
    selected('Library and caller fixes');
    for(const id of ['ipOnly','ipMac','ipQnx']){
      await ready();click('#ipNext');
      await until(()=>el(id).getAttribute('aria-pressed')==='true');
    }
    assert.match(el('ipDecision').textContent,/7\/7 passed · 4 controls matched/);
    const rows=el('ipRunRows').textContent;
    click('#ipRunPanel > summary');
    click('#ipRunTrace > summary');
    assert(available(el('ipControlRows')));
    assert.match(el('ipControlRows').textContent,/Checked caller · failed close · exit 1/);
    click('#ipShowField');await until(()=>el('viewName').textContent==='Downstream callers');
    click('#ipFieldScan');await until(()=>w.location.hash==='#copies');
    assert(available(el('ipPickFolder')));
    assert(!available(el('ipFieldNext')));
    click('#ipBack');await until(()=>w.location.hash==='#impact');
    assert.equal(el('ipRunRows').textContent,rows);
    assert.equal(el('ipQnx').getAttribute('aria-pressed'),'true');
    await switchTo('sensor');
    await until(()=>available(el('stReduce')));
    assert(!available(el('stFault')));
    click('#stReduce');
    assert(available(el('stRecover')));
    assert.equal(el('stTimeline').querySelectorAll('button').length,3);
    click('#stEditor > summary');
    assert(available(el('stFault')));
    click('#stEditor > summary');
    click('#stRecover');
    assert.match(el('stEffect').textContent,/exit 0/);
    await switchTo('impact');
    assert.equal(el('ipRunRows').textContent,rows);
    assert.deepEqual(network,[]);
    console.log('PASS keyboard, menus, patch selection, diff, contextual exports, sensor editing, host checks and return to verified result');
  } finally { p.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1});
