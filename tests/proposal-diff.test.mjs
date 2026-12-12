import assert from 'node:assert/strict';
import test from 'node:test';
import { changedFields } from '../web/proposal-diff.mjs';
import { preset } from '../web/scheduler.mjs';

const events = [
  { generation: 1, sequence: 1, value: 8 },
  { generation: 2, sequence: 1, value: 5 },
  { generation: 1, sequence: 2, value: 9 },
  { generation: 2, sequence: 2, value: 6 },
];

test('the removed late event is shown at its original position, keeping the next event intact', () => {
  const before = { events };
  const after = { events: events.toSpliced(2, 1) };
  assert.deepEqual(changedFields(before, after), [
    { label: 'Event 3 · generation', before: '1', after: undefined },
    { label: 'Event 3 · sequence', before: '2', after: undefined },
    { label: 'Event 3 · value', before: '9', after: undefined },
  ]);
  const bundle = (scenario) => ({ release: { scenario } });
  assert.deepEqual(changedFields(bundle(after), bundle(before)), [
    { label: 'Event 3 · generation', before: undefined, after: '1' },
    { label: 'Event 3 · sequence', before: undefined, after: '2' },
    { label: 'Event 3 · value', before: undefined, after: '9' },
  ]);
});

test('a step reorder and repeated Replay events keep deterministic positions', () => {
  const before = { steps: ['clock', 'mutex', 'pipe'] };
  const after = { steps: ['mutex', 'clock', 'pipe'] };
  assert.deepEqual(changedFields(before, after), [
    { label: 'Step 1', before: '"clock"', after: undefined },
    { label: 'Step 2', before: undefined, after: '"clock"' },
  ]);
  const repeated = { events: Array(64).fill(events[0]) };
  const shortened = { events: repeated.events.slice(1) };
  assert.deepEqual(
    changedFields(repeated, shortened).map((row) => row.label),
    ['Event 64 · generation', 'Event 64 · sequence', 'Event 64 · value'],
  );
});

test('a scheduler edit is scoped to the changed task and field', () => {
  const before = preset('preemption');
  const after = structuredClone(before);
  assert.deepEqual(changedFields(before, after), []);
  after.tasks[1].cpu--;
  assert.deepEqual(changedFields(before, after), [{ label: 'Task 2 · cpu', before: '7', after: '6' }]);
  assert.deepEqual(before, preset('preemption'));
});

test('nested edits preserve absent fields, nulls, zero values, booleans and JSON string escapes', () => {
  assert.deepEqual(
    changedFields(
      { budgetNs: {}, notes: 'Line 1\nLine 2', parent: null, input: { enabled: true, bit: 4 } },
      { budgetNs: { pipe: 50 }, notes: '', input: { enabled: false, bit: 0 } },
    ),
    [
      { label: 'budgetNs.pipe', before: undefined, after: '50' },
      { label: 'notes', before: '"Line 1\\nLine 2"', after: '""' },
      { label: 'parent', before: 'null', after: undefined },
      { label: 'input.enabled', before: 'true', after: 'false' },
      { label: 'input.bit', before: '4', after: '0' },
    ],
  );
  assert.deepEqual(changedFields(undefined, { id: 'lock-path', budgetNs: {} }), [
    { label: 'id', before: undefined, after: '"lock-path"' },
    { label: 'budgetNs', before: undefined, after: '{}' },
  ]);
});
