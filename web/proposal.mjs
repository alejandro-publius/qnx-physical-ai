// A proposal embeds both snapshots. Rebuild the inputs and derive the diff at
// review time so the sender cannot supply a different change list or verdict.
import { requireRecord } from '../replay/model.mjs';
import { buildPack, MAX_BYTES, verifyPack } from './pack.mjs';

export const PROPOSAL_SCHEMA = 'qnx-hub/proposal-v1';
export const MAX_PROPOSAL_BYTES = 2 * MAX_BYTES + 4096;
const encoder = new TextEncoder();

function label(value, name, limit, multiline = false) {
  if (
    typeof value !== 'string' ||
    !value ||
    value !== value.trim() ||
    value.length > limit ||
    /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(multiline ? value.replaceAll('\n', '') : value)
  )
    throw Error(`${name} must be plain text up to ${limit} characters without surrounding spaces.`);
  return value;
}

export async function propose(draft) {
  requireRecord(draft, ['base', 'head', 'summary', 'author'], 'proposal draft');
  const summary = label(draft.summary, 'Summary', 500, true);
  const author = label(draft.author, 'Author', 64);
  const [base, head] = await Promise.all([verifyPack(draft.base), verifyPack(draft.head)]);
  if (diffPacks(base, head).every((row) => row.change === 'unchanged'))
    throw Error('Change at least one input or its order before proposing a merge.');
  const body = { schema: PROPOSAL_SCHEMA, base, head, summary, author };
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(body)));
  const sha256 = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  return { ...body, sha256 };
}

export async function verifyProposal(input) {
  requireRecord(input, ['schema', 'base', 'head', 'summary', 'author', 'sha256'], 'proposal');
  if (input.schema !== PROPOSAL_SCHEMA) throw Error('Unknown proposal version.');
  const { base, head, summary, author, sha256 } = input;
  const proposal = await propose({ base, head, summary, author });
  if (proposal.sha256 !== sha256) throw Error('Proposal checksum mismatch. Ask for a fresh export.');
  return proposal;
}

export async function readProposal(text) {
  if (
    typeof text !== 'string' ||
    text.length > MAX_PROPOSAL_BYTES ||
    encoder.encode(text).length > MAX_PROPOSAL_BYTES
  )
    throw Error(`Choose a proposal up to ${MAX_PROPOSAL_BYTES / 1024} KiB.`);
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    throw Error('Choose a valid JSON proposal.');
  }
  return verifyProposal(input);
}

function family({ kind, data }) {
  if (kind === 'recipe' || kind === 'replay') return kind + ':' + data.id;
  if (kind === 'cases') return kind + ':' + data.release.scenario.id;
  if (kind === 'device') return kind + ':' + data.device;
  return kind;
}

function variant({ kind, data }) {
  if (kind === 'recipe') return data.version;
  if (kind === 'cases') return data.release.version;
  if (kind === 'scheduler') return data.experiment;
}

function differences(a, b) {
  if (a === b) return 0;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return 1;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let count = 0;
  for (const key of keys) count += differences(a[key], b[key]);
  return count;
}

// Up to 24 items. Reserve exact matches globally before pairing edits. A
// changed version can replace an old release, but never displace a same-version
// match. Several scenarios may share a model, so prefer the closest settings.
function pairs(before, after) {
  const candidates = [];
  before.forEach((a, from) => {
    after.forEach((b, to) => {
      if (family(a) !== family(b)) return;
      const rank = a.sha256 === b.sha256 ? 0 : variant(a) === variant(b) ? 1 : 2;
      const edits = rank && differences(a.data, b.data);
      candidates.push({ from, to, rank, edits, gap: Math.abs(from - to) });
    });
  });
  candidates.sort((a, b) => a.rank - b.rank || a.edits - b.edits || a.gap - b.gap);
  const matched = new Map();
  const used = new Set();
  for (const { from, to } of candidates) {
    if (matched.has(to) || used.has(from)) continue;
    matched.set(to, from);
    used.add(from);
  }
  return { matched, used };
}

// A longest increasing subsequence of source indices remains in relative
// order, even if additions or deletions shifted every absolute position.
// Prefer paths containing fixed points when several have the same length.
function stationary(matched) {
  const paths = [];
  const empty = { indices: [], fixed: 0 };
  const better = (a, b) =>
    a.indices.length > b.indices.length ||
    (a.indices.length === b.indices.length && a.fixed > b.fixed);
  let best = empty;
  for (const [to, from] of [...matched].sort(([a], [b]) => a - b)) {
    let previous = empty;
    for (const path of paths)
      if (path.indices.at(-1) < from && better(path, previous)) previous = path;
    const path = {
      indices: [...previous.indices, from],
      fixed: previous.fixed + Number(from === to),
    };
    paths.push(path);
    if (better(path, best)) best = path;
  }
  return new Set(best.indices);
}

// Takes verified packs. Walk the proposed order, then list removed inputs in
// base order. A modified row carries both positions even when it also moved.
export function diffPacks(base, head) {
  const { matched, used } = pairs(base.items, head.items);
  const kept = stationary(matched);
  const rows = head.items.map((after, to) => {
    const from = matched.get(to) ?? null;
    const before = from === null ? null : base.items[from];
    let change = 'added';
    if (before) {
      if (before.sha256 !== after.sha256) change = 'modified';
      else change = kept.has(from) ? 'unchanged' : 'moved';
    }
    return { kind: after.kind, change, before, after, from, to };
  });
  base.items.forEach((before, from) => {
    if (!used.has(from))
      rows.push({ kind: before.kind, change: 'removed', before, after: null, from, to: null });
  });
  return rows;
}

// Base indices identify existing inputs across edits. New inputs use their
// digest so independent identical additions coalesce without overwriting edits.
function branch(base, pack) {
  const items = new Map();
  for (const { from, after } of diffPacks(base, pack))
    if (after) items.set(from ?? after.sha256, after);
  return items;
}

function inversions(order, id) {
  const position = order.indexOf(id);
  if (position < 0) return [];
  return order.filter((other, i) => typeof other === 'number' && other < id !== i < position);
}

// Combine pairwise ordering constraints. Adopt a changed order over the base,
// keep insertion anchors on each side, and reject cycles. For unrelated new
// items at the same insertion point the current pack's items come first.
function mergeOrder(ids, incoming, local) {
  const predecessors = new Map(ids.map((id) => [id, new Set()]));
  const direction = (order, a, b) =>
    order.includes(a) && order.includes(b) ? Math.sign(order.indexOf(a) - order.indexOf(b)) : 0;
  for (let i = 0; i < ids.length; i++) {
    const a = ids[i];
    for (const b of ids.slice(i + 1)) {
      const left = direction(incoming, a, b);
      const right = direction(local, a, b);
      let order = left || right;
      if (left && right && left !== right) {
        if (typeof a !== 'number' || typeof b !== 'number') return null;
        order = left === Math.sign(a - b) ? right : left;
      }
      if (order < 0) predecessors.get(b).add(a);
      if (order > 0) predecessors.get(a).add(b);
    }
  }
  const result = [];
  while (predecessors.size) {
    const next = [...predecessors].find(([, deps]) => !deps.size);
    if (!next) return null;
    result.push(next[0]);
    predecessors.delete(next[0]);
    for (const deps of predecessors.values()) deps.delete(next[0]);
  }
  return result;
}

export async function mergePacks(base, head, current) {
  [base, head, current] = await Promise.all([base, head, current].map(verifyPack));
  const draft = {};
  const conflicts = [];
  for (const key of ['title', 'author', 'notes']) {
    if (head[key] === base[key]) draft[key] = current[key];
    else if (current[key] === base[key] || current[key] === head[key]) draft[key] = head[key];
    else conflicts.push(`Both versions changed the pack ${key}.`);
  }
  const incoming = branch(base, head);
  const local = branch(base, current);
  const proposedOrder = [...incoming.keys()];
  const localOrder = [...local.keys()];
  const merged = new Map([...local, ...incoming]);
  base.items.forEach((original, id) => {
    const a = incoming.get(id);
    const b = local.get(id);
    const label = `Input ${id + 1} (${family(original)})`;
    const left = inversions(proposedOrder, id);
    const right = inversions(localOrder, id);
    if ((!a && right.length) || (!b && left.length))
      conflicts.push(`${label} was moved in one version and removed in the other.`);
    else if (
      left.length &&
      right.length &&
      (left.length !== right.length || left.some((x) => !right.includes(x)))
    )
      conflicts.push(`${label} was reordered differently in both versions.`);
    if (a?.sha256 === b?.sha256) return;
    if (a?.sha256 === original.sha256 || b?.sha256 === original.sha256) {
      const chosen = a?.sha256 === original.sha256 ? b : a;
      if (chosen) merged.set(id, chosen);
      else merged.delete(id);
    } else if (a && b) conflicts.push(`${label} was modified differently in both versions.`);
    else conflicts.push(`${label} was modified in one version and removed in the other.`);
  });
  if (conflicts.length) return { pack: null, conflicts };
  const order = mergeOrder([...merged.keys()], proposedOrder, localOrder);
  if (!order)
    return { pack: null, conflicts: ['The two versions require incompatible input orders.'] };
  try {
    // Enforce Exchange limits, ID collisions and cross-branch Casebook ancestry.
    const pack = await buildPack({ ...draft, items: order.map((id) => merged.get(id)) });
    return { pack, conflicts };
  } catch (error) {
    return { pack: null, conflicts: [error.message] };
  }
}
