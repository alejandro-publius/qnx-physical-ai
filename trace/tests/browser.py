"""Optional Chromium acceptance test. Set CHROMIUM to an installed binary, or use Playwright's default."""
from pathlib import Path
import json,os,tempfile
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
url=(root/'index.html').as_uri()
fail=[]
def page(b,w,h):
    t=b.new_page(viewport={'width':w,'height':h},accept_downloads=True,offline=True)
    t.set_default_timeout(5000)
    t.on('pageerror',lambda x:fail.append(str(x)))
    t.on('request',lambda r:fail.append(r.url) if r.url.startswith(('http:','https:')) else None)
    return t
def checkwidth(t,s):
    t.wait_for_timeout(75)
    v=t.evaluate('[document.documentElement.scrollWidth,innerWidth]')
    assert v[0]<=v[1],(s,v)
def save(t,selector,name):
    with t.expect_download() as d:t.click(selector)
    d.value.save_as(str(name))
def put(t,text):
    t.set_input_files('#return',{'name':'import.json','mimeType':'application/json','buffer':text.encode()})
    t.wait_for_timeout(110)
with sync_playwright() as pl, tempfile.TemporaryDirectory() as folder:
    path=Path(folder)
    b=pl.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--no-sandbox'])
    print('Chromium',b.version,'offline mode')
    for w,h in [(1440,900),(1280,720),(768,1024),(390,844),(320,700)]:
        t=page(b,w,h)
        t.goto(url)
        t.fill('#search','Guest')
        assert t.locator('[data-find]:visible').count()==2
        t.fill('#search','r1065')
        assert t.locator('[data-find]:visible').count()==1
        assert t.locator('[data-find]:visible').get_attribute('href')=='#fifo'
        t.fill('#search','Reconnect')
        assert t.locator('[data-find]:visible').count()==1
        t.fill('#search','')
        t.click('#start');t.wait_for_selector('text=False alert',strict=False)
        assert 'False alert' in t.locator('.verdict h2').inner_text()
        t.select_option('#policy','1')
        assert '1,908' in t.locator('.metrics').inner_text()
        t.click('#apply')
        assert 'Stale pulse rejected' in t.locator('.verdict').inner_text()
        assert t.locator('.tag b').all_inner_texts()==['Tag 0','Tag 1']
        t.click('#apply')
        assert 'Real alert kept' in t.locator('.verdict').inner_text()
        assert t.locator('.step').inner_text()=='Step 19 / 20'
        for s in ['home','pulse','evidence','review','station','learn','audit','fifo']:
            t.goto(url+'#'+s)
            checkwidth(t,s)
        assert len(t.frames)==2
        t.frames[1].get_by_role('heading',name='Would you merge this patch?').wait_for()
        t.frames[1].click('#longRun')
        assert '200 of 200 trials failed' in t.frames[1].locator('#rulingTitle').inner_text()
        print('PASS ',w,h,'catalog search, false alert, repair, genuine alert, all views and embedded FIFO')
        t.close()
    t=page(b,1280,800);t.goto(url+'#pulse')
    for j in range(4):
        t.select_option('#sample',str(j))
        for k in range(3):
            t.select_option('#policy',str(k))
            for z in (1,10,13,14,15,16,17,18,19,20):
                t.locator('#scrub').evaluate("(el,n)=>{el.value=n;el.dispatchEvent(new Event('change'))}",z)
                assert 'Step '+str(z)+' / 20' in t.locator('.step').inner_text()
    t.goto(url+'#home');t.click('#start');t.click('#apply')
    save(t,'#kit',path/'pulse-kit.mjs')
    assert (path/'pulse-kit.mjs').read_bytes()==(root/'pulse-kit.mjs').read_bytes()
    t.click('#reviewLink');t.click('#bad');assert 'Rejected' in t.locator('#reviewStatus').inner_text()
    t.set_input_files('#return',root/'evidence/linux-all.txt')
    t.click('#accept')
    save(t,'#export',path/'case.json')
    obj=json.loads((path/'case.json').read_text())
    assert obj['focus']==dict(sample=1,policy=2,step=15)
    t.reload();t.click('#openSaved')
    assert 'Stale pulse rejected' in t.locator('.verdict h2').inner_text()
    u=page(b,1280,800);u.goto(url+'#review')
    assert not u.locator('#savedBox').count()
    for change in [{'sourceSha256':'0'*64},{'decision':{}},{'report':obj['report'][:-6]},{'focus':{'sample':1,'policy':2,'step':10}}]:
        put(u,json.dumps({**obj,**change}))
        assert 'Rejected' in u.locator('#reviewStatus').inner_text()
    u.set_input_files('#return',path/'case.json')
    u.click('#accept');u.click('#openSaved')
    assert 'Stale pulse rejected' in u.locator('.verdict h2').inner_text()
    u.click('#apply');assert 'Real alert kept' in u.locator('.verdict h2').inner_text()
    print('PASS  120 replay states, exact kit bytes, reject changed report, digest, decision, truncation and invalid checkpoint')
    print('PASS  Local save, reload, case export and import into a fresh isolated browser context')
    t.goto(url+'#audit');assert '1 wrong decision' in t.locator('#auditResult').inner_text()
    example=t.input_value('#events')
    t.fill('#events',example.replace('CHECK 1 1','CHECK 1 0'));t.click('#run')
    assert 'All decisions match' in t.locator('#auditResult').inner_text()
    t.fill('#events','<script>');t.click('#run')
    assert 'Log outside' in t.locator('#auditResult').inner_text()
    assert not fail,fail
    print('PASS  Synthetic log, corrected decisions, invalid log, no script errors or HTTP requests')
    b.close()
