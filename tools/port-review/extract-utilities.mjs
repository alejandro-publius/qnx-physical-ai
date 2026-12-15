import { isDeepStrictEqual } from 'node:util';
import { pilotLog } from './import.mjs';

// The caller verifies the file hashes. These declarations distinguish the three
// runs, including the two reruns that staged the same 180 utility tests.
const runs = [
  {fmt:21, spdlog:1, 'yaml-cpp':1, osqp:3, 'json-c':28, ruckig:1, 'backward-cpp':5,
    mbedtls:148, wolfssl:2, libarchive:1137, libzmq:121},
  {'json-c':28, libarchive:180},
  {libarchive:180}
];
const suites = {bsdcat:18, bsdtar:80, bsdcpio:50, bsdunzip:32};
const target = 'PPTEST-BEGIN QNX portpilot 8.0.0 2026/06/05-16:26:03EDT x86pc x86_64';

function utilityRun(text, index) {
  if (typeof text !== 'string') throw new TypeError('Expected a serial log string.');
  const lines = text.split(/\r?\n/);
  if (!lines.includes(target)) throw new Error('Unexpected QNX x86_64 target.');
  const blocks = pilotLog(text);
  const counts = Object.fromEntries(Array.from(blocks, ([library, rows]) => [library, rows.size]));
  if (!isDeepStrictEqual(counts, runs[index])) throw new Error('Unexpected staged libraries or totals.');

  const utilities = new Map();
  const countsBySuite = {};
  for (const [name, result] of blocks.get('libarchive')) {
    const [, line] = result;
    // All libarchive verdicts in this archive are standalone markers.
    if (!/^PPTEST libarchive \w+ (?:PASS rc=0|FAIL rc=(?:1|139)|SKIP rc=2)$/.test(lines[line - 1])) {
      throw new Error('Unexpected libarchive verdict.');
    }
    if (/^libarchive_test_\w+$/.test(name) && index === 0) continue;
    const suite = /^(bsdcat|bsdtar|bsdcpio|bsdunzip)_test_\w+$/.exec(name)?.[1];
    if (!suite) throw new Error('Unexpected libarchive test name.');
    countsBySuite[suite] = (countsBySuite[suite] ?? 0) + 1;
    utilities.set(name, result);
  }
  if (!isDeepStrictEqual(countsBySuite, suites)) throw new Error('Unexpected utility suite sizes.');
  return utilities;
}

// Preserve final1 order and physical line numbers. Join by exact identity,
// never by row position or by the intersection of whichever names survived.
export function utilities(logs) {
  if (!Array.isArray(logs) || logs.length !== 3) throw new Error('Expected three serial logs.');
  const [first, second, third] = Array.from(logs, utilityRun);
  return Array.from(first, ([name, result]) => {
    if (!second.has(name) || !third.has(name)) throw new Error('Utility test names changed.');
    return [name, ...result, ...second.get(name), ...third.get(name)];
  });
}
