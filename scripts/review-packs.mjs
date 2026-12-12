// Run from a trusted Hub checkout. Both commits supply JSON data only.
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openGitCommits, readBlobs } from '../lib/audit-git.mjs';
import { markdown, reviewProposal } from '../lib/proposal-run.mjs';
import { MAX_BYTES } from '../web/pack.mjs';
import { propose } from '../web/proposal.mjs';
import { verifiedCatalog } from './catalog-packs.mjs';

const usage = 'Usage: node scripts/review-packs.mjs REPO BASE_SHA HEAD_SHA [--run] [--json]';
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const limit = 'Pack shelf exceeds 64 files or 2 MiB.';

async function snapshot({ git, hash }, commit) {
  // Inspect the directory itself. A symlink named packs must never look like
  // an empty shelf. List just one level and check sizes before reading blobs.
  const root = await git(['ls-tree', '-z', '--full-tree', commit, '--', 'packs'], 1024);
  if (!root.length) return new Map();
  const tree = /^040000 tree ([a-f0-9]+)\tpacks\0$/.exec(utf8.decode(root));
  if (!tree || !hash.test(tree[1])) throw Error('Expected a regular packs directory.');
  const raw = await git(['ls-tree', '-lz', '--full-tree', tree[1], '--'], 64 * 1024);
  const entries = utf8.decode(raw).split('\0');
  if (entries.pop() !== '' || entries.length > 64) throw Error(limit);
  const candidates = [];
  const seen = new Set();
  let total = 0;
  for (const entry of entries) {
    const file = /^100(?:644|755) blob ([a-f0-9]+) +(\d+)\t([^/]+)$/.exec(entry);
    if (!file || !hash.test(file[1])) throw Error('Only regular pack blobs are allowed.');
    const [, id, size, path] = file;
    if (seen.has(path) || Buffer.byteLength(path) > 255) throw Error('Invalid Git pack filename.');
    seen.add(path);
    if (Number(size) > MAX_BYTES) throw Error('A pack exceeds 256 KiB.');
    total += Number(size);
    if (total > 2 * 1024 * 1024) throw Error(limit);
    if (path !== '.DS_Store') candidates.push({ id, path });
  }
  const skipped = [];
  const blobs = await readBlobs(git, candidates, skipped);
  if (skipped.length) throw Error('Cannot verify a pack blob. ' + skipped[0].reason + '.');
  const files = new Map(blobs.map(({ path, text }) => [path, text]));
  return verifiedCatalog(files.keys(), (name) => {
    const text = files.get(name);
    return { size: Buffer.byteLength(text), read: () => text };
  });
}

const digests = (pack) => pack.items.map((item) => item.sha256);
const sameOrder = (a, b) => digests(a).join() === digests(b).join();
const identity = (pack) => digests(pack).sort().join();

function describe(kind, name, base, head) {
  return {
    kind,
    path: 'packs/' + name,
    baseSha256: base?.sha256 ?? null,
    headSha256: head?.sha256 ?? null,
    metadata: base && head ? ['title', 'author', 'notes'].filter((k) => base[k] !== head[k]) : [],
  };
}

function verdict(changes, run) {
  if (!changes.length) return 'unchanged';
  if (changes.some((c) => c.review?.status === 'incomplete')) return 'incomplete';
  if (
    changes.some(
      (c) => c.kind === 'removed' || c.review?.blockers.length || c.review?.status === 'fail',
    )
  )
    return 'blocked';
  if (changes.some((c) => !c.review)) return 'manual-review';
  if (!run) return 'dry-run';
  if (changes.every((c) => c.review.status === 'observed')) return 'observed';
  if (changes.some((c) => c.review.status !== 'pass')) return 'manual-review';
  return 'pass';
}

export async function reviewPacks(repo, base, head, { run = false } = {}) {
  const commits = await openGitCommits(repo, base, head);
  const before = await snapshot(commits, base);
  const after = await snapshot(commits, head);
  const changes = [];
  // A catalog cannot contain the same input set twice. Only infer a rename
  // for an identical set. A rename with changed content stays a blocked
  // removal and a separate addition, with no guessed ancestry.
  const added = new Map();
  for (const [name, pack] of after) if (!before.has(name)) added.set(identity(pack), name);
  for (const [name, original] of before) {
    const next = after.get(name);
    if (!next) {
      const target = added.get(identity(original));
      if (!target) changes.push(describe('removed', name, original, null));
      else {
        const renamed = after.get(target);
        changes.push({
          ...describe('renamed', target, original, renamed),
          previousPath: 'packs/' + name,
          reordered: !sameOrder(original, renamed),
        });
        added.delete(identity(original));
      }
    } else if (original.sha256 !== next.sha256) {
      if (sameOrder(original, next)) changes.push(describe('metadata', name, original, next));
      else {
        const change = describe('modified', name, original, next);
        const proposal = await propose({
          base: original,
          head: next,
          summary: 'Review committed inputs in ' + change.path,
          author: next.author,
        });
        change.review = await reviewProposal(proposal, { run, base: original });
        changes.push(change);
      }
    }
  }
  for (const name of added.values()) changes.push(describe('added', name, null, after.get(name)));
  return {
    schema: 'qnx-hub/git-pack-review-v1',
    base,
    head,
    run,
    status: verdict(changes, run),
    changes,
  };
}

const labels = {
  unchanged: 'No pack changes',
  blocked: 'Changes blocked',
  incomplete: 'Incomplete evidence',
  'manual-review': 'Manual review required',
  'dry-run': 'Dry review',
  observed: 'Observations only · manual review required',
  pass: 'Host checks passed',
};

function line(change) {
  const { kind, path, previousPath, metadata, review } = change;
  const prefix = previousPath ? '`' + previousPath + '` → ' : '';
  const fields = metadata.length ? ' · ' + metadata.join(', ') : '';
  let result = 'Manual review required';
  if (kind === 'removed') result = 'Blocked · coverage removed';
  if (review) {
    const count = review.blockers.length;
    result = count ? count + (count === 1 ? ' blocker' : ' blockers') : labels[review.status];
  }
  return `- ${prefix}\`${path}\` · ${kind}${fields}${change.reordered ? ' · reordered' : ''} · ${result}`;
}

export function summary(report) {
  // Paths are validated ASCII filenames. The proposal renderer quotes authored
  // text as literal spans. Keep a complete index within the step summary limit.
  const lines = [
    '# QNX Hub pack review · ' + labels[report.status],
    '',
    `Base \`${report.base}\` → Head \`${report.head}\``,
    '',
    report.run
      ? 'Host checks apply only to packs with modified inputs at the same path. No QNX target ran.'
      : 'Dry review. No host or QNX checks ran.',
    'Models and recordings are observations. Review additions, renames and metadata-only changes manually.',
    '',
    ...report.changes.map(line),
  ];
  let bytes = Buffer.byteLength(lines.join('\n'));
  for (const { path, review } of report.changes) {
    if (!review) continue;
    const section = `\n---\n\n## \`${path}\`\n\n${markdown(review)}`;
    bytes += Buffer.byteLength(section) + 1;
    if (bytes > 960 * 1024) {
      lines.push('', 'Detailed output exceeds the summary limit. Use `--json` for the full report.');
      break;
    }
    lines.push(section);
  }
  return lines.join('\n');
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  const [repo, base, head, ...flags] = args;
  if (
    args.length < 3 ||
    new Set(flags).size !== flags.length ||
    flags.some((flag) => !['--run', '--json'].includes(flag))
  )
    throw Error(usage);
  process.env.TMPDIR = resolve(tmpdir());
  const report = await reviewPacks(repo, base, head, { run: flags.includes('--run') });
  console.log(flags.includes('--json') ? JSON.stringify(report, null, 2) : summary(report));
  process.exitCode = report.status === 'incomplete' ? 2 : report.status === 'blocked' ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(
      'Pack review failed. ' +
        error.message.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').slice(0, 500),
    );
    process.exitCode = 2;
  });
}
