import { readJSON, verifyReplay } from '../replay/evidence.mjs';
import { requireRecord } from '../replay/model.mjs';

function readPair(path) {
  const pair = readJSON(path);
  requireRecord(pair, ['legacy', 'fixed'], 'replay pair');
  const legacy = verifyReplay(pair.legacy);
  const fixed = verifyReplay(pair.fixed);
  if (legacy.mode !== 'legacy' || fixed.mode !== 'fixed') throw new Error('Reports are in the wrong mode slots.');
  if (legacy.target !== fixed.target || legacy.consumer !== fixed.consumer || legacy.caseSha256 !== fixed.caseSha256) {
    throw new Error('Within a pair, target, consumer and case must match.');
  }
  return { legacy, fixed };
}

function inspect({ scenario, actual, expected, firstMismatch }) {
  const mismatches = [];
  let recovery = null, newest = 0;
  for (const [i, { generation, sequence }] of scenario.events.entries()) {
    const revision = generation * 1000 + sequence;
    if (actual[i] !== expected[i]) {
      mismatches.push({ event: i + 1, actual: actual[i], expected: expected[i] });
    } else if (mismatches.length && recovery === null && revision > newest &&
               (actual[i] !== actual[i - 1] || expected[i] !== expected[i - 1])) {
      recovery = i + 1;
    }
    newest = Math.max(newest, revision);
  }
  return { firstMismatch, mismatches, recovery };
}

function compareMode(host, other) {
  const i = host.actual.findIndex((value, j) => value !== other.actual[j]);
  return {
    firstDifference: i < 0 ? null : { event: i + 1, host: host.actual[i], other: other.actual[i] },
    host: inspect(host), other: inspect(other),
  };
}

function compare(args) {
  if (args.length !== 2) throw new Error('Usage: node scripts/compare-targets.mjs host-pair.json other-pair.json');
  const host = readPair(args[0]);
  const other = readPair(args[1]);
  if (host.legacy.target !== 'host') throw new Error('The first pair must be a host baseline.');
  const { consumer, caseSha256, scenario, target } = other.legacy;
  if (host.legacy.consumer !== consumer || host.legacy.caseSha256 !== caseSha256) {
    throw new Error('Both pairs must use the same consumer and case.');
  }
  const legacy = compareMode(host.legacy, other.legacy);
  const fixed = compareMode(host.fixed, other.fixed);
  return {
    comparison: target === 'host' ? 'host-repeat' : 'host-to-qnx',
    baseline: 'host', target, consumer, caseId: scenario.id, caseSha256, events: scenario.events.length,
    identical: legacy.firstDifference === null && fixed.firstDifference === null,
    legacy, fixed,
    scope: 'Recorded display values only. Runner identity, target execution and timing are unverified.',
  };
}

try {
  const result = compare(process.argv.slice(2));
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.identical ? 0 : 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
