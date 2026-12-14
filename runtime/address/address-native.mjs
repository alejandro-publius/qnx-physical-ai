// Serial protocol for a second, independent execution of the three C binaries.
// Only fixed source revisions and the built-in case list can enter this script.
import { addressCases, addressSources, addressScore, addressHash } from './address.mjs';

const names=['original','proposal','followup'];
const check=(ok,label)=>{if(!ok) throw Error('QNX address check failed for '+label+'.');};
const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');
const known=[...addressSources,'1f1e2b6028258a4dbbeab0eb07640569d5105807d582c9712c57f56e03e1fa4b',
  '9fba604ba4ea3b9c887fb69101ce94bcf7cfb36249cec14051099ba96a6e52ec'];
export function addressScript(nonce) {
  check(/^[a-f0-9]{32}$/.test(nonce),'identifier');
  const rows=addressCases(), marker='HUB-ADDRESS-'+nonce+'-';
  const text=['echo '+marker+'BEGIN','for binary in original proposal followup', 'do',
    '  echo '+marker+'$binary'];
  for(let i=0;i<rows.length;){
    const flag=rows[i][0], words=[];
    check(['-a','-b'].includes(flag),'flag');
    while (i<rows.length && rows[i][0]===flag && words.length<32) {
      const token=rows[i++][1];
      check(/^[a-zA-Z0-9.+]+$/.test(token),'test input');
      words.push("'"+token+"'");
    }
    text.push('  for arg in '+words.join(' '),'  do',
      '    /system/bin/hub-$binary '+flag+' "$arg" 0 0 2>&1 || echo HUB-EXIT-$?', '  done');
  }
  return [...text,'done','echo '+marker+'END',''].join('\n');
}

export async function inspectAddressGuest(input,capture) {
  const {serial,build,manifest}=input;
  check(capture?.schema==='hub-mac-serial/1' && capture.release==='#projects/qnx-ipc/1.0.0','release');
  check([serial,build,manifest].every(v=>typeof v==='string' && v.length>0 && v.length<=1048576),'limits');
  check(await sha(serial)===capture.serialSha256 && await sha(build)===capture.buildSha256,'serial and build digests');
  const nonce=capture.nonce, script=addressScript(nonce), marker='HUB-ADDRESS-'+nonce+'-';
  const entries=manifest.trimEnd().split('\n');
  const files=[...names.map(n=>'src/address/'+n+'.c'),'src/address/pca9685.h','src/address/cases.sh',...names.map(n=>'bin/'+n)];
  const pins=[...known,await sha(script)];
  check(entries.length===files.length,'file count');
  entries.forEach((e,i)=>{
    const parts=e.split('  ');
    check(parts.length===2 && /^[a-f0-9]{64}$/.test(parts[0]) && parts[1]===files[i] &&
      (i>=pins.length || parts[0]===pins[i]),files[i]);
  });
  const lines=serial.replaceAll('\r\n','\n').split('\n');
  const header='HUB-ADDRESS-SHA256-'+await sha(manifest);
  let j=lines.indexOf(header);
  check(j>0 && lines.filter(s=>s.startsWith('HUB-ADDRESS-SHA256-')).length===1,'embedded compiler digest');
  const boot=lines.slice(0,j);
  check(boot.filter(s=>s==='HUB-SERIAL-ONLY-v1').length===1 &&
    !/memory fault|core dumped|segmentation fault|Starting (sshd|Networking)/i.test(serial),'serial-only startup');
  check(lines.filter(s=>s.startsWith('HUB-ADDRESS-')).length===6,'frame count');
  const want=value=>check(lines[++j]===value,'frame '+value);
  want(marker+'BEGIN');
  const cases=addressCases();
  const rows=names.map((name,i)=>{
    want(marker+name);
    const values=cases.map(([flag],index)=>{
      const row=lines[++j];
      if(row===(flag==='-a'?'Invalid address':'Invalid bus')){
        want('HUB-EXIT-1');
        return null;
      }
      check(typeof row==='string' && /^(0|[1-9][0-9]{0,9}) (0|[1-9][0-9]{0,9})$/.test(row),name+' case '+(index+1));
      const [bus,address]=row.split(' ').map(Number);
      check(flag==='-a'?bus===1:address===64,'unchanged option');
      return flag==='-a'?address:bus;
    });
    return {name,sha256:pins[i],binary:entries[5+i].slice(0,64),values,score:addressScore(values)};
  });
  want(marker+'END');
  while(lines[j+1]==='') j++;
  want('HUB8-'+nonce+'-BEGIN');want('QNX');
  check(/^8(\.\d+)+$/.test(lines[++j]),'OS version');
  const release=lines[j];want('x86_64');
  check(lines.filter(x=>x==='HUB8-'+nonce+'-END').length===1,'completed serial suite');
  return {rows,release,contract:await addressHash(cases),digest:await sha(manifest),count:cases.length*rows.length};
}

export async function verifyRecordedPair(host,pair) {
  check(Array.isArray(pair) && pair.length===2 &&
    await addressHash(pair)==='d954e13d1a0a0b428b14c7c694ebf3e65bc0d25f44307d518b1e5ef744e0d2af','published pair');
  return Promise.all(pair.map(async ({data,digest,proof})=>{
    check(await sha(JSON.stringify(data.capture,null,2)+'\n')===digest && data.bootFault===false,'capture integrity');
    const native=await inspectAddressGuest(proof,data.capture);
    return {digest,native,comparison:compareAddressTargets(host,native)};
  }));
}

export function compareAddressTargets(host,guest) {
  check(host.contract===guest.contract && host.rows.length===3,'case order');
  const differences=[];
  for (const [i,row] of guest.rows.entries()) {
    const other=host.rows[i];
    check(other.sha256===row.sha256 && other.values.length===row.values.length,'source identity');
    row.values.forEach((v,k)=>{if(v!==other.values[k]) differences.push([i,k]);});
  }
  return {compared:guest.count,differences,matched:guest.count-differences.length};
}
