"""Offline Playwright checks for the transport view. Includes the filtered QNX capture."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import json,os
root=Path(__file__).resolve().parents[1]
url=(root/'QNX-Hub-Trace.html').as_uri()
record=root/'evidence'/'qnx-trace-1.json'
errors=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--no-sandbox'])
 for w,h in [(1440,900),(1280,720),(768,1024),(390,844),(320,700)]:
  page=b.new_page(viewport={'width':w,'height':h},offline=True)
  page.set_default_timeout(3500)
  page.on('pageerror',lambda ex:errors.append(str(ex)))
  page.on('request',lambda r:errors.append(r.url[:60]) if r.url.startswith('http') else None)
  page.goto(url)
  at=page.locator
  def width():
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),w
  def test(title):
   expect(at('.trVerdict h2')).to_have_text(title)
   width()
  test('False alert')
  page.click('[data-stop="13"].pathItem');test('Receive R1')
  page.click('#trNext');test('Send R5')
  page.keyboard.press('ArrowRight');test('False alert')
  page.select_option('#trPolicy','1');test('False alert')
  page.click('#trApply');test('Stale pulse rejected')
  assert at('.tag b').all_text_contents()==['Tag 0','Tag 1']
  page.click('#trRaw')
  expect(at('#trRows')).to_contain_text('E 2 2 15 K 1 0 1 5 1 -1 0 0')
  width()
  page.click('#trApply');test('Real alert kept')
  page.click('#trApply');test('False alert')
  page.click('.jump[data-stop="19"]');test('Real alert kept')
  page.click('#trStart');test('False alert')
  with page.expect_download() as d:page.click('#traceSave')
  assert d.value.path().read_bytes()==record.read_bytes()
  page.set_input_files('#trFile',record)
  expect(at('#traceMsg')).to_contain_text('Imported rows match')
  width()
  obj=json.loads(record.read_text());obj['raw']=obj['raw'].replace('E 2 0 15 K 1','E 2 0 15 K 3')
  page.set_input_files('#trFile',{'name':'bad.json','mimeType':'application/json','buffer':json.dumps(obj).encode()})
  expect(at('#traceMsg')).to_contain_text('Rejected')
  test('False alert')
  if w==1440:
   page.evaluate("""() => {for(let i=0;i<4;i++)for(let j=0;j<3;j++)for(let t=1;t<=20;t++){
     state={case:i,policy:j,step:t};transport();
     const v=transportRun.rows[(3*i+j)*20+t-1];
     if(!document.querySelector('.trVerdict .badge').textContent.includes('Step '+t+' · ')||
     !document.getElementById('trRows').textContent.includes(v.line))throw Error('row missing '+v.serial);
   }}""")
   print('PASS all 240 captured events show the matching application line.')
  page.goto(url+'#pulse')
  page.click('a[href="#transport"]')
  expect(at('.trVerdict')).to_be_visible()
  page.goto(url+'#evidence')
  with page.expect_download() as d:page.click('#sweepLog')
  assert d.value.path().read_bytes()==(root/'evidence'/'posix-sweep.txt').read_bytes()
  width()
  assert not errors,errors
  print('PASS',w,h,'offline trace, policy switch, positive control, raw rows, exports, import and rejection')
  page.close()
 b.close()
