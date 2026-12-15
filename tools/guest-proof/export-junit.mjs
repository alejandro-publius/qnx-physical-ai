// Convert the recorded baseline, candidate and smallest repair without running
// any guest software. A case covers both the clean control and the fault.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readEvidence} from '../review-challenge/evidence.mjs';
import {createReview} from '../review-challenge/engine.mjs';
import {audit} from '../review-challenge/audit.mjs';

const directory = new URL('./junit/',import.meta.url);
const xml = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;');

function suite(review,pair,side) {
  const set = pair[side];
  const passed = pair[side+'Pass'];
  const tests = pair.rows.length;
  const failures = tests-passed;
  const properties = {
    origin:'Converted from a recorded QNX guest capture. No new execution.',
    target:review.target, environment:'QEMU with simulated I²C', set,
    source:review.path, sha256:review.sha256,
    contract:'Clean exit 0. After the service exits, report the failed close with exit 1. The harness must read byte 73 from the replacement service.'
  };
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<testsuite name="QNX I²C service exit · set '+set+'" tests="'+tests+'" failures="'+failures+'" errors="0" skipped="0">',
    '  <properties>',
    ...Object.entries(properties).map(([key,value]) =>
      '    <property name="'+key+'" value="'+xml(value)+'"/>'),
    '  </properties>'
  ];
  for (const [i,row] of pair.rows.entries()) {
    const {error,failure,next} = review.table[set].rows[i];
    lines.push('  <testcase name="'+xml(row.name)+'">');
    if (!row[side]) {
      // The independent audit establishes reporting as the only failure in
      // these variants. Refuse to label an unrelated fault as a hidden close.
      assert.deepEqual([error,failure,next],[-4,0,73]);
      const why = 'Cleanup returned '+error+' but the program exited '+failure+'. Expected exit 1.';
      lines.push('    <failure type="UnreportedCloseError" message="'+xml(why)+'">'+
        'The harness read byte '+next+' after the service restarted. The caller hid the failed close.</failure>');
    }
    lines.push('    <system-out>'+xml(review.path)+'#L'+row[side+'CleanLine']+' clean · '+xml(row[side+'CleanRaw']),
      xml(review.path)+'#L'+row[side+'Line']+' service exit · '+xml(row[side+'Raw'])+'</system-out>',
      '  </testcase>');
  }
  lines.push('</testsuite>','');
  return {name:'set-'+set+'.xml',passed,tests,xml:lines.join('\n')};
}

export function junitReports(read) {
  const data = readEvidence(read);
  const review = createReview(data);
  audit(data,review);
  const pair = review.compare(35,61);
  assert.equal(pair.best,63);
  return ['before','after','best'].map(side => suite(review,pair,side));
}

export function verifyReports(read = name => readFileSync(new URL(name,directory))) {
  const reports = junitReports();
  for (const report of reports) {
    if (!Buffer.from(report.xml).equals(read(report.name)))
      throw Error('JUnit report differs from the recorded cases in '+report.name);
  }
  return reports;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length && !(args.length === 1 && args[0] === '--check'))
      throw Error('Use node tools/guest-proof/export-junit.mjs [--check]');
    const reports = args.length ? verifyReports() : junitReports();
    if (!args.length) {
      mkdirSync(directory,{recursive:true});
      for (const report of reports) writeFileSync(new URL(report.name,directory),report.xml);
    }
    console.log((args.length ? 'Verified' : 'Converted')+' JUnit XML · recorded QNX guest · QEMU with simulated I²C');
    for (const r of reports) console.log('tools/guest-proof/junit/'+r.name+' · '+r.passed+'/'+r.tests+' passed');
  } catch (error) {
    console.error('JUnit export failed. '+error.message);
    process.exitCode = 2;
  }
}
