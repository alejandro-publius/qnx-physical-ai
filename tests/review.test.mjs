import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { analyzeBuildLogs, redactedBuildReport } from '../web/build-log.mjs';
import { inspectResults, resultPlan } from '../web/results.mjs';
import { campaignNote, evidence } from '../web/review.mjs';

test('a skipped diagnostic makes the review partial even when the new log looks clean', () => {
  const error = '/private/app.c:7: error: hidden-value';
  const long = error + 'x'.repeat(8192);
  const render = (before, after) => evidence({ logs: redactedBuildReport(analyzeBuildLogs({ before, after })) });
  const partial = render(error, long);
  assert.match(partial, /Partial comparison/);
  assert.match(partial, /before and after · 0 and 1/);
  assert.match(partial, /1 no longer seen/);
  assert.match(partial, /build outcome is unknown/);
  assert.doesNotMatch(partial, /private|hidden-value/);
  assert.match(render(long, error), /before and after · 1 and 0/);
  assert.doesNotMatch(render(error, error), /Partial comparison/);
});

test('review distinguishes a requested QNX target with failed preflight from a completed host run', async () => {
  const { pins, study } = JSON.parse(readFileSync(new URL('../web/results-data.json', import.meta.url)));
  const target = 'x86_64';
  const manifest = {
    schema: 'qnx-hub/target-check-v1', target,
    scope: 'QNX target reported by runner. Runner and observations unauthenticated.',
    status: 'incomplete',
    preflight: { status: 'incomplete', reason: 'environment',
      detail: 'Source QNX SDP 8 and set QNXHUB_SSH to a trusted SSH alias or user@host.' },
    checks: resultPlan(target).map(job => ({ ...job, status: 'skipped' })),
  };
  const files = { 'manifest.json': JSON.stringify(manifest, null, 2) + '\n' };
  const note = campaignNote(await inspectResults(files, pins));
  assert.match(note, /Requested QNX x86_64 · preflight incomplete · 0 of 11 reports present/);
  assert.match(note, /No execution confirmed/);
  assert.doesNotMatch(note, /Reported QNX/);
  assert.match(campaignNote(await inspectResults(study, pins)), /Host only · pass · 7 of 7 reports present/);
});
