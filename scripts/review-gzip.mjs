import { crc32 } from 'node:zlib';

// The offline HTML has an exact Git and CSP hash. Node distributions ship
// different zlib encoders, so even level 9 and a fixed OS byte can drift.
// Use one RFC 1951 fixed-code block with a deterministic nearest-match rule.
// Only the seven small, local build inputs are encoded here. Browsers still
// decode the resulting gzip stream with DecompressionStream.
const lengths = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
const distances = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];

function reverse(value, bits) {
  let result = 0;
  for (let i=0; i<bits; i++) result = (result << 1) | ((value >>> i) & 1);
  return result;
}

const codes = Array.from({length:288}, (_,i) => {
  const [value,bits] = i < 144 ? [48+i,8] : i < 256 ? [400+i-144,9]
    : i < 280 ? [i-256,7] : [192+i-280,8];
  return [reverse(value,bits),bits];
});

export function reviewGzip(body) {
  const bytes = Buffer.from(body);
  const output = [31,139,8,0,0,0,0,0,0,255];
  let accumulator = 0, used = 0;
  function write(value,bits) {
    accumulator |= value << used;
    used += bits;
    while (used >= 8) {
      output.push(accumulator & 255);
      accumulator >>>= 8;
      used -= 8;
    }
  }
  function symbol(n) {
    write(codes[n][0],codes[n][1]);
  }
  function copy(length,distance) {
    let l = lengths.length - 1;
    while (lengths[l] > length) l--;
    symbol(257+l);
    if (l >= 8 && l < 28) write(length-lengths[l],(l >>> 2)-1);
    let d = distances.length - 1;
    while (distances[d] > distance) d--;
    write(reverse(d,5),5);
    if (d >= 4) write(distance-distances[d],(d >>> 1)-1);
  }

  // A 32 KiB sliding window indexed by a three-byte prefix. Limit probes on
  // repetitive input. Ties keep the closest match and overlapping copies work.
  const window = 32768;
  const head = new Int32Array(65536).fill(-1);
  const previous = new Int32Array(window).fill(-1);
  const prefix = i => ((bytes[i]*251+bytes[i+1])*251+bytes[i+2]) & 65535;
  write(3,3); // BFINAL = 1, BTYPE = 01
  for (let i=0; i<bytes.length;) {
    const limit = Math.min(258,bytes.length-i);
    let best = 2, distance = 0;
    if (limit >= 3) {
      let candidate = head[prefix(i)];
      for (let probes=0; candidate>=0 && i-candidate<=window && probes<128; probes++) {
        if (bytes[candidate+best] === bytes[i+best]) {
          let count = 0;
          while (count<limit && bytes[candidate+count] === bytes[i+count]) count++;
          if (count > best) {
            best = count;
            distance = i-candidate;
            if (count === limit) break;
          }
        }
        candidate = previous[candidate % window];
      }
    }
    if (best === 2 || (best === 3 && distance > 4096)) {
      symbol(bytes[i]);
      best = 1;
    } else copy(best,distance);
    const end = i+best;
    while (i<end) {
      if (i+2 < bytes.length) {
        const key = prefix(i);
        previous[i % window] = head[key];
        head[key] = i;
      }
      i++;
    }
  }
  symbol(256);
  if (used) output.push(accumulator);
  const trailer = Buffer.alloc(8);
  trailer.writeUInt32LE(crc32(bytes),0);
  trailer.writeUInt32LE(bytes.length,4);
  return Buffer.concat([Buffer.from(output),trailer]);
}
