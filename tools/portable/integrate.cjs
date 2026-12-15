// The packaging stage carries two complete documents. Their individual CSPs
// remain in the selected DOM, in addition to this bootstrap's exact hashes.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const hash=script=>"'sha256-"+createHash('sha256').update(script).digest('base64')+"'";
const quoted=html=>JSON.stringify(html).replaceAll('<','\\u003c');
function launch(workspace,review){
  const reviewing=new URLSearchParams(location.search).get('tool')==='review';
  if(reviewing&&!location.hash){
    try { history.replaceState(null,'','#select'); }
    catch {location.replace('#select');}
  }
  // Parse the saved document inertly and replace the bootstrap in full.
  // Only its original script is reactivated, with the same bytes and type.
  const parsed=new DOMParser().parseFromString(reviewing?review:workspace,'text/html');
  const original=parsed.querySelector('script');
  const slot=parsed.createComment('entry');
  original.replaceWith(slot);
  const script=document.createElement('script');
  if(original.type)script.type=original.type;
  script.textContent=original.textContent;
  const root=document.adoptNode(parsed.documentElement);
  document.documentElement.replaceWith(root);
  if(reviewing){
    // The review snapshots a clean DOM before mounting the view picker.
    // Delay the cross-page link until that snapshot can no longer contain it.
    const home=()=>{
      const brand=document.querySelector('header a.brand');
      brand.setAttribute('href','?tool=workspace#home');
      brand.setAttribute('aria-label','QNX Hub · Home');
    };
    const watch=new MutationObserver(()=>{
      if(document.querySelector('#tabs [aria-current="page"]')){watch.disconnect();home()}
    });
    watch.observe(document.getElementById('tabs'),{attributes:true,attributeFilter:['aria-current'],subtree:true});
  }
  slot.replaceWith(script);
}
module.exports=function integrate(workspace){
  const review=fs.readFileSync('QNX-Hub-Review.html','utf8').replaceAll('\r\n','\n');
  function verify(html){
    const policy=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
    const code=html.match(/<script(?: type="module")?>([\s\S]*?)<\/script>/)[1];
    assert(policy.includes(hash(code)),'Inline script and CSP do not match');
    assert(!policy.includes("'unsafe-eval'"));
    return policy.match(/'sha256-[^']+'/g);
  }
  const loader='document.addEventListener("DOMContentLoaded",()=>('+launch+')('+quoted(workspace)+','+quoted(review)+'),{once:true});';
  const hashes=[...new Set([hash(loader),...verify(workspace),...verify(review)])].join(' ');
  const policy="default-src 'none'; script-src 'wasm-unsafe-eval' "+hashes+"; style-src 'unsafe-inline'; img-src data:; frame-src about: blob:; base-uri 'none'; form-action 'none'; connect-src 'none'";
  const notices=[
    fs.readFileSync(require('node:path').join(__dirname,'NOTICES.txt'),'utf8'),
    'Phila bedside monitor · portable C inputs by Ebenworks Systems',
    'https://github.com/ebenworks-systems/phila-bedside-monitor-qnx',
    fs.readFileSync('tools/reproduce/phila/LICENSE','utf8'),
    'QNX Raspberry Pi Hardware Component Samples · Apache License 2.0 (above)',
    fs.readFileSync('twins/bench/i2c/checkout/NOTICE.md','utf8'),
    'Package listings · https://repo.oss.qnx.com/ · Public index metadata only.',
  ].join('\n').replaceAll('\r\n','\n')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QNX Hub</title></head><body><noscript>Enable JavaScript to open QNX Hub offline.</noscript><template id="notices">'+notices+'</template><script>'+loader+'</script></body></html>';
};
