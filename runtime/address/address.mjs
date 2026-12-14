// The contract is explicit. A leading zero never changes the base.
// This is an input-format study. No physical device is involved.
export const addressBase = '4d3db29046f3a732508f976bcb94970326838aba';
export const addressHead = '73fe6a5c3523a9242c21f7cda815fdc6b5b0a4be';
export const addressVersion = 'hub-pca9685-options/1';
export const addressSources = [
  '5e195ba8b1697983630b105468e2b96b1d9611b376b96c2e0de4677b9af3f0eb',
  '963e48f82f866bf932c94b4fa6cd834fe724a663382ac0869526c32d8e4b66e5',
];
const series = (n,fn) => Array.from({length:n}, (_,i)=>fn(i));
export function addressCases() {
  return [
    ...series(128,n=>['-a',String(n),n]),
    ...series(128,n=>['-a','0x'+n.toString(16),n]),
    ...series(128,n=>['-a',String(n).padStart(3,'0'),n]),
    ...series(16,n=>['-b',String(n).padStart(2,'0'),n]),
    ...['0x','0X','65x','08y','+','none','0x41tail','1.5'].map(s=>['-a',s,null]),
  ];
}
export function addressScore(values) {
  const cases = addressCases();
  if (!Array.isArray(values) || values.length !== cases.length) throw Error('Every case needs one answer.');
  const failures = [], groups = [0,0,0,0,0];
  for (let i=0;i<cases.length;i++) {
    const value = values[i];
    if (value !== null && !(Number.isInteger(value) && value>=0 && value<=2147483647))
      throw Error('Use an integer result or null for a rejected input.');
    if (value === cases[i][2]) continue;
    failures.push(i);
    groups[i<384 ? Math.floor(i/128) : i<400 ? 3 : 4]++;
  }
  return {failures,groups,count:cases.length-failures.length};
}
export async function addressHash(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
}
const allowed = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,47}$/;
export async function createAddressReturn(alias,project,revision,values) {
  if (![alias,project].every(s=>typeof s==='string' && allowed.test(s)) ||
      typeof revision!=='string' || !/^[a-f0-9]{40}$/.test(revision) || /^0+$/.test(revision))
    throw Error('Use a short alias, project slug and full lowercase Git commit ID.');
  addressScore(values);
  const record = {schema:addressVersion, contract:await addressHash(addressCases()),
    reviewed:addressHead, alias, project, revision, values};
  return {...record,sha256:await addressHash(record)};
}
export async function readAddressReturn(text) {
  if (typeof text!=='string'||text.length>24000) throw Error('Choose a small trial return JSON.');
  const data=JSON.parse(text);
  const {alias,project,revision,values}=data;
  const checked=await createAddressReturn(alias,project,revision,values);
  if (JSON.stringify(checked)!==JSON.stringify(data)) throw Error('Changed result or wrong trial version.');
  return checked;
}
export function compareAddressReturns(a,b) {
  if (a.alias!==b.alias || a.project!==b.project || a.revision===b.revision || a.contract!==b.contract)
    throw Error('Use two different commits of the same project with the same alias and contract.');
  const left=new Set(addressScore(a.values).failures), right=new Set(addressScore(b.values).failures);
  return {fixed:[...left].filter(i=>!right.has(i)),newFailures:[...right].filter(i=>!left.has(i))};
}

export async function verifyAddressStudy(data) {
  if (await addressHash(data)!=='71d50f90a942cf3a6007ff8d1ecfc2f315a0fc21abb5ae3f7ff4984e751a7003' ||
      data.schema!==addressVersion || data.base!==addressBase || data.head!==addressHead ||
      data.contract!==await addressHash(addressCases()) ||
      addressSources.some((x,i)=>x!==data.rows[i].sha256)) throw Error('The option recording changed.');
  const scores=data.rows.map(r=>addressScore(r.values));
  const before=new Set(scores[0].failures), after=new Set(scores[1].failures);
  return {rows:data.rows,scores, cases:addressCases(),
    repaired:[...before].filter(i=>!after.has(i)),
    lost:[...after].filter(i=>!before.has(i)),
    remaining:[...before].filter(i=>after.has(i))};
}
