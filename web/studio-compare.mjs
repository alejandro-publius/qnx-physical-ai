// The browser and CLI compare the same parsed recordings. No study code runs here.
import { deviceIds as ids, devices, runSchema } from './studio-sources.mjs';

const digest = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const scope = 'Compares recorded values only. Platform labels and digests cannot establish where code ran. Both recordings may share a fault.';

function fields(obj, name, expected) {
  if (!obj || typeof obj !== 'object' || Object.getPrototypeOf(obj) !== Object.prototype)
    throw Error('Expected a JSON object for ' + name + '.');
  const keys = Reflect.ownKeys(obj);
  if ((expected && (keys.length !== expected.length || !expected.every(k => Object.hasOwn(obj, k)))) ||
      keys.some(k => {
        const d = Object.getOwnPropertyDescriptor(obj, k);
        return typeof k !== 'string' || !d.enumerable || !Object.hasOwn(d, 'value');
      })) throw Error('Missing or unexpected fields in ' + name + '.');
  return keys;
}

function identity(run, reference) {
  fields(run, 'Studio run', ['schema', 'target', 'system', 'release', 'processor', 'buildSha256', 'resultsSha256', 'devices']);
  const { schema, target, system, release, processor, buildSha256, resultsSha256 } = run;
  if (schema !== runSchema) throw Error('Choose a Studio run JSON file from the verify command.');
  if (reference && target !== 'host') throw Error('The reference must be a host recording.');
  fields(run.devices, 'devices', ids);
  const included = reference && system === 'Host' && release === 'unknown' &&
    processor === 'unknown' && buildSha256 === null && resultsSha256 === null;
  if (!included) {
    if (!digest(buildSha256) || !digest(resultsSha256)) throw Error('Invalid build or results SHA-256.');
    const cpu = target === 'x86_64' ? ['x86_64', 'amd64'] : ['aarch64le', 'aarch64', 'arm64'];
    if (typeof release !== 'string' || !/^[A-Za-z0-9_.+-]{1,256}$/.test(release) ||
        typeof processor !== 'string' || (target === 'host'
          ? !['Linux', 'Darwin'].includes(system) || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(processor)
          : !['aarch64le', 'x86_64'].includes(target) || system !== 'QNX' ||
            !/^8(?:\.\d+)+$/.test(release) || !cpu.includes(processor)))
      throw Error('Check the reported target, system, release and processor.');
  }
  return { target, system, release, processor, buildSha256, resultsSha256 };
}

function checkStudy(study, id) {
  const limit = 100 * 1024;
  let remaining = limit;
  function visit(value, depth) {
    if (depth > 24 || --remaining < 0) throw Error('Study too large or deeply nested for ' + id + '.');
    if (value === null || typeof value === 'boolean' || Number.isSafeInteger(value)) return;
    if (typeof value === 'string' && value.length <= 4096) {
      remaining -= value.length;
      return;
    }
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype ||
          value.length > remaining || Reflect.ownKeys(value).length !== value.length + 1)
        throw Error('Invalid array in ' + id + '.');
      for (let i = 0; i < value.length; ++i) {
        const entry = Object.getOwnPropertyDescriptor(value, i);
        visit(entry?.value, depth + 1);
      }
      return;
    }
    if (!value || typeof value !== 'object') throw Error('Expected JSON values with safe integers in ' + id + '.');
    for (const key of fields(value, id)) {
      if (key.length > 128 || /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(key)) throw Error('Invalid key in ' + id + '.');
      remaining -= key.length;
      visit(value[key], depth + 1);
    }
  }
  if (!fields(study, id + ' study').length) throw Error('Empty study for ' + id + '.');
  visit(study, 0);
  if (new TextEncoder().encode(JSON.stringify(study)).length > limit) throw Error(id + ' study exceeds 100 KiB.');
}

function sourceInfo(device, id) {
  fields(device, id, ['id', 'source', 'revision', 'hashes', 'study']);
  const { source, revision, hashes } = device;
  const names = fields(hashes, id + ' source hashes').sort();
  if (device.id !== id || typeof source !== 'string' || !/^[\w. +\/-]{1,512}$/.test(source) ||
      source.split('/').some(p => !p.trim() || p === '.' || p === '..') ||
      typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision) ||
      !names.includes('sample.c') || !names.includes('record.c') || names.length > 32 ||
      names.some(k => !/^[\w.+-]{1,128}\.[ch]$/.test(k) || !digest(hashes[k])))
    throw Error('Invalid source identity or hashes for ' + id + '.');
  checkStudy(device.study, id);
  return { source, revision, hashes: Object.fromEntries(names.map(k => [k, hashes[k]])) };
}

// Keep absent fields distinct from explicit null. Never copy entire subtrees into a diagnostic.
function describe(value) {
  if (value === undefined) return { type: 'missing' };
  if (Array.isArray(value)) return { type: 'array', length: value.length };
  if (value !== null && typeof value === 'object') return { type: 'object', keys: Object.keys(value).length };
  return value;
}

function firstDifference(a, b, path = '') {
  if (a === b) return null;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return { path, reference: describe(a), candidate: describe(b) };
  if (Array.isArray(a)) {
    for (let i = 0; i < Math.max(a.length, b.length); ++i) {
      const diff = firstDifference(a[i], b[i], path + '/' + i);
      if (diff) return diff;
    }
  } else {
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const diff = firstDifference(Object.hasOwn(a, k) ? a[k] : undefined, Object.hasOwn(b, k) ? b[k] : undefined,
        path + '/' + k.replaceAll('~', '~0').replaceAll('/', '~1'));
      if (diff) return diff;
    }
  }
  return null;
}

function compare(reference, candidate, synthetic) {
  const result = {
    schema: 'qnx-hub/studio-comparison-v1', scope, synthetic,
    reference: identity(reference, true),
    candidate: synthetic ? null : identity(candidate, false),
    equal: true, devices: {},
  };
  for (const id of ids) {
    const a = reference.devices[id], b = candidate.devices[id];
    const source = sourceInfo(a, id);
    const mismatch = firstDifference(source, sourceInfo(b, id));
    if (mismatch) throw Error('Incompatible ' + id + ' source at ' + mismatch.path + '. Use the same Studio kit.');
    const diff = firstDifference(a.study, b.study);
    result.devices[id] = { ...source, equal: !diff, firstDifference: diff };
    if (diff) result.equal = false;
  }
  return result;
}

export function compareBoard(reference, candidate) {
  return compare(reference, candidate, false);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function deviceRow(id, { source, revision, hashes, firstDifference: diff }) {
  const row = element('details');
  row.open = Boolean(diff);
  row.className = diff ? 'sc-different' : 'sc-match';
  const summary = element('summary', devices[id].name);
  summary.append(element('strong', diff ? 'Differs' : 'Matches'));
  row.append(summary);
  if (diff) {
    const values = element('dl');
    for (const [label, value] of [['First change in study', diff.path], ['Host', JSON.stringify(diff.reference)],
      ['Candidate', JSON.stringify(diff.candidate)]]) {
      values.append(element('dt', label), element('dd', value));
    }
    row.append(values);
  }
  row.append(element('p', source + ' @ ' + revision, 'sc-source'));
  for (const [name, sha] of Object.entries(hashes)) row.append(element('p', name + ' · ' + sha, 'sc-source'));
  return row;
}

export function mountComparison({ main, reference, jsonFile }) {
  let ticket = 0, report;
  const root = element('section');
  root.id = 'studio-compare';
  const actions = element('div', undefined, 'sc-actions');
  function button(id, label, action) {
    const node = element('button', label);
    node.id = 'studio-compare-' + id;
    node.type = 'button';
    node.onclick = action;
    actions.append(node);
    return node;
  }
  const input = element('input');
  input.id = 'studio-compare-file';
  input.type = 'file';
  input.accept = '.json,application/json';
  input.hidden = true;
  const status = element('p');
  status.id = 'studio-compare-status';
  status.setAttribute('role', 'status');
  const results = element('div');
  button('choose', 'Choose run', () => input.click()).className = 'blue';
  button('example', 'Try a synthetic change', () => load());
  const download = button('download', 'Download comparison', () =>
    jsonFile(report.synthetic ? 'synthetic-comparison.json' : 'studio-comparison.json', report));
  const reset = button('reset', 'Reset', () => clear());
  root.append(element('h2', 'Compare with the host recording'),
    element('p', 'Drop a Studio run JSON file here or choose one from this device. Up to 2 MiB. Files stay in this tab.'),
    input, actions, status, results);
  main.replaceChildren(root);

  function clear(message = '') {
    ++ticket;
    report = undefined;
    reset.hidden = !message;
    download.hidden = true;
    results.replaceChildren();
    status.textContent = message;
  }
  async function load(files) {
    clear('Reading recording…');
    const request = ticket;
    try {
      if (files) {
        if (files.length !== 1 || !files[0].size || files[0].size > 2 * 1024 * 1024)
          throw Error('Choose one nonempty JSON file up to 2 MiB.');
        const text = await files[0].text();
        if (request !== ticket) return;
        report = compareBoard(reference, JSON.parse(text));
      } else {
        const sample = JSON.parse(JSON.stringify(reference));
        sample.devices.climate.study.flips[4].sample[0] = 25000;
        report = compare(reference, sample, true);
      }
      const matches = ids.filter(id => report.devices[id].equal).length;
      const run = report.candidate;
      status.textContent = (report.synthetic ? 'Synthetic example' : files[0].name) +
        ' · ' + matches + ' of ' + ids.length + ' devices match';
      results.append(element('p', run
        ? 'Reported target · ' + [run.target, run.system + ' ' + run.release, run.processor,
            'Build ' + run.buildSha256.slice(0, 12), 'Results ' + run.resultsSha256.slice(0, 12)].join(' · ')
        : 'We changed one temperature reading from 30.469 °C to 25 °C in a copy of the host data. Values below use thousandths of a degree.'),
        ...ids.map(id => deviceRow(id, report.devices[id])), element('p', scope));
      download.hidden = false;
    } catch (error) {
      if (request === ticket) clear(error instanceof SyntaxError ? 'Invalid JSON. Choose a Studio run from the verify command.' : error.message);
    }
  }
  input.onchange = () => {
    if (input.files.length) load(Array.from(input.files));
    input.value = '';
  };
  root.ondragover = event => { event.preventDefault(); root.classList.add('sc-over'); };
  root.ondragleave = () => root.classList.remove('sc-over');
  root.ondrop = event => {
    event.preventDefault();
    root.classList.remove('sc-over');
    load(Array.from(event.dataTransfer.files));
  };
  clear();
  return () => { ++ticket; };
}
