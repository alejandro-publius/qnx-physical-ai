// A retrospective, read-only comparison of pinned C++ write-size checks.
// No compiler, network calls, project imports from outside Hub or subprocesses.
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { read, identify, readPins } from '../../scripts/compare-copies.mjs';
import { lcdStream, expectedWrite } from '../../lcd/stream.mjs';

const local = file => read(new URL(file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = obj => sha(JSON.stringify(obj));
const pins = JSON.parse(local('pins.json'));
const history = pins.inputs.slice(0, -1);
const check = (ok, reason) => { if (!ok) throw Error(reason); };
const reviewed = '8f56f4aab1e38c94d2b433075f2813fbb6245ec5db13c24ab376ccc8d26505df';

function text(file, hash) {
  const bytes = local('../../' + file);
  check(sha(bytes) === hash, 'Changed Hub input ' + file);
  return bytes.toString('utf8');
}

// Use one clean service row from each boot. All writes have the same shape.
function hubInputs() {
  const service = text('lcd/service.c', 'b8ab1a7bbebc377e1255663a1dd3a726e08b1db8157db6e17a1da10925750821');
  const stream = lcdStream();
  const {calls, hash} = expectedWrite(stream, 'stop', 0, 0);
  const row = ['stop', 0, 0, 'LCD', calls, 0, 0, calls, hash, 0, 1, 0, 0, 0, 0, 0, 0].join(' ');
  const logs = [
    [2, 'f5b8dc57cc36fc5e9e58ad854e6386805c4834fe5f218cd2a0ae487c83754d08'],
    [4, '681165be84267e40b15af25b87395dbf49dd3d366bafb6dbae2b64ce1350f8c2']
  ].map(([cpu, sha256]) => {
    const lines = text('lcd/evidence/qnx' + cpu + '.txt', sha256).split('\n');
    const line = lines.indexOf(row) + 1;
    check(lines[1] === 'QNX 8.0.0 x86_64' && line > 5 && lines[4].startsWith('GUEST cpus=' + cpu + ' '),
      'Unexpected LCD guest recording.');
    return {cpu, line, sha256};
  });
  const length = Number(service.match(/h\.len!=(\d+)/)?.[1]);
  check(length === 2 && service.includes('bytes[sizeof(h)]!=0') && service.includes('data=bytes[sizeof(h)+1]'),
    'Unexpected LCD service contract.');

  const root = '../../twins/bench/i2c/';
  const samples = JSON.parse(local(root + 'pins.json'));
  function sample(file) {
    const bytes = local(root + 'sources/' + file);
    check(sha(bytes) === samples[file].sha256, 'Sample differs from its pin.');
    return bytes.toString('utf8');
  }
  const light = sample('program4.c'), climate = sample('program7.c'), pwm = sample('pca9685.c');
  check(light.includes('smbus_write_byte(BUS, I2C_ADDR, 0x10)') &&
    climate.includes('smbus_write_block(BUS, SHT3X_ADDR, SHT3X_BREAK_CMD, sizeof(SHT3X_BREAK_CMD))') &&
    /SHT3X_BREAK_CMD\[\]\s*=\s*\{0x30, 0x93\}/.test(climate) &&
    /smbus_write_block_data\([^;]+PCA9685_ALL_LED_ON_L, buffer, 4\)/.test(pwm),
    'Unexpected control call.');
  return {lcd: {target: 'QNX 8.0.0 x86_64', callsPerCleanRun: calls, checksum: hash, logs},
    probes: [
      {sample: 'BH1750', mode: 'direct', payload: 1},
      {sample: 'SHT3x', mode: 'direct', payload: 2},
      {sample: 'PCA9685', mode: 'register', payload: 4},
      {sample: 'LCD', mode: 'register', payload: length - 1}
    ]};
}

// Source extraction is deliberately limited to the reviewed files. A declaration
// is not enough. Resolve the constant actually referenced by each branch.
function driver(source) {
  const lines = source.split('\n');
  const start = lines.findIndex(s => s.includes('I2CDevice::write('));
  const end = lines.indexOf('}', start);
  check(start >= 0 && end > start, 'Missing write method.');
  const write = lines.slice(start, end);
  const branches = write.flatMap((s, i) => s.includes('std::holds_alternative<') ? [i] : []);
  check(branches.length === 2, 'Unexpected branch count.');
  function branch(index) {
    const offset = branches[index];
    const block = write.slice(offset, branches[index + 1]);
    const line = i => start + offset + i + 1;
    const guard = block.findIndex(s => s.includes('if(mem.size'));
    const header = block.findIndex(s => s.includes('msg->hdr.len'));
    const send = block.findIndex(s => s.includes('DCMD_I2C_SEND,'));
    const prefix = index ? Number(block.join('\n').match(/MEM_ADDR_SIZE = (\d+);/)?.[1]) : 0;
    check(block[0].includes(index ? '<mem_access_t>' : '<direct_access_t>') &&
      guard < header && header > 0 && header < send && prefix === index &&
      block[header].includes(index ? 'MEM_ADDR_SIZE+mem.size;' : '= mem.size;') &&
      (!index || block.some(s => s.includes('msg->bytes[0] = mem.addr;'))), 'Unexpected write layout.');
    let minimum = null;
    if (guard !== -1) {
      const symbol = block[guard].match(/mem\.size < (MIN_\w+)\)/)?.[1];
      const declaration = write.find(s => s.includes('const int ' + symbol + ' = '));
      minimum = Number(declaration?.match(/= (\d+);/)?.[1]);
      check(Number.isInteger(minimum) && block[guard + 2].includes('return I2C_ERROR_OPERATION_FAILED;'),
        'Unsupported write guard.');
    }
    return {minimum, guardLine: guard < 0 ? null : line(guard), prefix, headerLine: line(header)};
  }
  return {direct: branch(0), register: branch(1)};
}

function demo(source) {
  const lines = source.split('\n');
  const helper = lines.slice(115, 123).join(' ');
  check(helper.includes('mem_access_t send_pck;') && helper.includes('send_pck.size = size;') &&
    helper.includes('meta_data = send_pck;') && helper.includes('return meta_data;'), 'Unexpected packet helper.');
  const calls = lines.flatMap((s, i) => {
    if (!s.includes('device.write(')) return [];
    const match = lines[i - 1].match(/packet = recv_packet\((\w+), &command, (\d+)\);/);
    check(match && s.trim() === 'device.write(packet);', 'Unrecognized write site.');
    const reg = lines.find(t => t.startsWith('#define ' + match[1] + ' '))?.split(' ').at(-1);
    check(/^0x[0-9A-F]{2}$/.test(reg), 'Missing register.');
    return [{line: i + 1, register: reg, mode: 'register', payload: Number(match[2]), resultUsed: false}];
  });
  check(calls.length > 0, 'No demo writes.');
  return calls;
}

export function extract(load) {
  const files = pins.inputs.map(pin => {
    const bytes = load(pin.name);
    check(identify(bytes, [{...pin, id: pin.name}]).id === pin.name, 'Wrong source bytes for ' + pin.name);
    return bytes.toString('utf8');
  });
  const drivers = files.slice(0, -1).map(driver);
  // Check that the entire target change is deletion of two constants and guards.
  const lines = files[3].split('\n');
  const {direct, register} = drivers[3];
  const constants = lines.findIndex(s => s.includes('const int MIN_MEM_WRITE_SIZE'));
  const removed = [[constants + 1, 3], [direct.guardLine, 5], [register.guardLine, 5]];
  for (const [first, count] of removed.toReversed()) lines.splice(first - 1, count);
  check(constants >= 0 && lines.join('\n') === files[4], 'Unexpected change outside the two size guards.');
  return {drivers, removed, demo: demo(files.at(-1))};
}

function verdict(driver, probe) {
  const {minimum, prefix} = driver[probe.mode];
  return minimum !== null && probe.payload < minimum ? 'blocked' : 'allows ' + (probe.payload + prefix);
}

// Only the first three snapshots and Hub operations enter probe selection.
export function select(prefix, probes) {
  const candidates = probes.filter(p => {
    const [first, neutral, changed] = prefix.map(d => verdict(d, p));
    return first === neutral && first !== 'blocked' && changed === 'blocked';
  });
  check(candidates.length === 1, 'Expected one distinguishing operation.');
  return candidates[0];
}

export function calculate(facts) {
  const uw = readPins().find(pin => pin.id === 'uw');
  const last = history.at(-1);
  check(uw.repo === pins.repo && ['ref','path','blob','sha256'].every(k => last[k] === uw[k]),
    'Different downstream revision from the Hub comparison.');
  const hub = hubInputs();
  const selected = select(facts.drivers.slice(0, 3), hub.probes);
  const matches = facts.demo.filter(p => p.mode === selected.mode && p.payload === selected.payload);
  const rows = facts.drivers.map((driver, i) => ({
    ref: history[i].ref.slice(0, 7),
    outcomes: Object.fromEntries(hub.probes.map(p => [p.sample, verdict(driver, p)])),
    blockedDemoSites: facts.demo.filter(p => verdict(driver, p) === 'blocked').length
  }));
  return {schema: 'hub.field-transfer/1', scope: 'Static write-size conditions only. No external code executed.',
    repository: pins.repo, pinsSha256: digest(pins), facts, hub, selected, rows, matchingDemoSites: matches.length};
}

export function verify(report, sourceFacts = null) {
  check(digest([pins, report.facts]) === reviewed, 'Source pins or saved observations changed.');
  const result = calculate(sourceFacts ?? report.facts);
  check(isDeepStrictEqual(result, report), 'Replay differs from saved receipt.');
  return result;
}

function main([mode, dir, ...rest]) {
  check((mode === 'verify' && dir === undefined) || (mode === 'replay' && dir && rest.length === 0),
    'Use verify or replay DIRECTORY.');
  const facts = dir ? extract(name => read(join(dir, name))) : null;
  const report = verify(JSON.parse(local('receipt.json')), facts);
  console.log(dir ? 'Seven source files and receipt agree.' : 'Rechecked saved facts and Hub evidence offline.');
  console.log('Static size check only. Allowed lengths include the register byte when present.');
  for (const row of report.rows)
    console.log([row.ref, ...Object.entries(row.outcomes).map(([key, value]) => key + ' ' + value)].join('  '));
  console.log(report.matchingDemoSites + ' later MPU6050 sites match the ' + report.selected.sample + ' write shape.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error(error.code ? 'Cannot read the required regular files.' : error.message);
    process.exitCode = 1;
  }
}
