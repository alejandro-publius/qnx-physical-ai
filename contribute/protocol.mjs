// Same schedule and plan identity in the browser and in the QNX CLI.
export const roles=['stock','cleanup','deferred','stop','candidate'];
export const target='QNX 8.0.0 x86_64';
export const digestPattern=/^[a-f0-9]{64}$/;
export function insist(ok,msg){if(!ok)throw Error(msg)}
export function jobFor(basis,source,at,cpu,id){
  insist(digestPattern.test(basis)&&digestPattern.test(source)&&typeof source==='string','Check the source checksum.');
  insist(Number.isInteger(at)&&at>=1&&at<=7794,'Choose write 1 through 7794.');
  insist(cpu===2||cpu===4,'Choose 2 or 4 vCPUs.');
  insist(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id),'Bad request ID.');
  return {format:'hub.lcd.contribution/1',basis,source,at,cpu,id};
}
export function schedule(job){
  const at=job.at;
  const used=new Set([at]);
  const extra=[1,44,7794,1+parseInt(job.id.slice(0,8),16)%7794].map(n=>{
    while(used.has(n))n=n%7794+1;
    used.add(n);
    return n;
  });
  return [[0,0],[0,1],[at,0],[at,1],...extra.map(n=>[n,0])];
}
export function scriptFor(job,digest){
  return ['echo "HUB-START '+job.id+' '+digest+'"',
    'echo "$(uname -s) $(uname -r) $(uname -p)"','echo "KERNEL $(uname -v)"',
    '/system/bin/hub-case-env || exit 7',
    'take() {','  val=$("/system/bin/hub-case-$1" "$2" "$3" 2>&1 >/dev/null)',
    '  rc=$?','  echo "$1 $2 $3 $val $rc"','  if [ "$rc" -gt 1 ]; then exit 3; fi','}',
    ...schedule(job).flatMap(([n,end])=>roles.map(r=>'take '+r+' '+n+' '+end)),
    'echo "HUB-END '+job.id+'"',''].join('\n');
}
export function planText(job){return JSON.stringify([job,scriptFor(job,'@plan@')])}
export const notice='QNX Raspberry Pi I2C sample, Apache-2.0. Local changes for QNX Hub.\n'+
  'I2C recovery from Mohit242-bit (PR #3), cleanup status from alejandro-publius (PR #13).\n'+
  'https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3\n'+
  'https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13\n\n';
