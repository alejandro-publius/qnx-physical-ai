import {ensure,OUT,oracle,describe} from './model.mjs';

// The report contains measurements only. The reviewer derives every verdict.
export function scan(model,platform,source,inputs,digest,outputs){
  return {schema:'hub.sht31.scan/1',base:model.base,adapter:model.adapter,platform,source,inputs,digest,outputs};
}
export async function inspectScan(model,report,fixture,hash){
  const {rows,bytes}=fixture;
  ensure(report?.schema==='hub.sht31.scan/1'&&report.base===model.base&&report.adapter===model.adapter,'Wrong sensor source or harness.');
  const {platform,source,inputs,digest,outputs}=report;
  ensure(typeof platform==='string'&&/^(darwin|linux) (arm64|x86_64)$/.test(platform),'Unsupported sensor host.');
  ensure(typeof source==='string'&&/^[a-f0-9]{64}$/.test(source)&&inputs===await hash(bytes),'Unexpected source ID or test inputs.');
  ensure(typeof outputs==='string'&&outputs.length===4*Math.ceil(rows.length*OUT/3),'Incomplete sensor scan.');
  const raw=Uint8Array.from(atob(outputs),c=>c.charCodeAt(0));
  ensure(raw.length===rows.length*OUT&&digest===await hash(raw),'Sensor output digest differs.');
  ensure(JSON.stringify(report)===JSON.stringify(scan(model,platform,source,inputs,digest,outputs)),'Unexpected fields in the sensor scan.');
  const failures=[],at=i=>raw.subarray(i*OUT,(i+1)*OUT);
  for(let i=0;i<rows.length;i++){
    const row=at(i),input=rows[i].input;
    const reading=describe(row);
    ensure(reading.attempts<=input[0]&&reading.ended<=1&&reading.init<=2&&reading.values.every(v=>!v||v.every(Number.isFinite)),'Unexpected sensor observation.');
    if(!oracle(input,'bounded').every((x,j)=>row[j]===x))failures.push(i);
  }
  return {platform,source,digest,failures,at,rows,raw};
}
