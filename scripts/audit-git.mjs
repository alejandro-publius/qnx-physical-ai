import { pathToFileURL } from 'node:url';
import { auditGit } from '../lib/audit-git.mjs';

const usage = 'Usage: node scripts/audit-git.mjs <repo> <before-commit-id> <after-commit-id> [--json]';

export async function runGitAudit(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(usage);
  const [repo, beforeId, afterId, flag] = args;
  if (args.length !== 3 && !(args.length === 4 && flag === '--json')) throw new Error(usage);
  const result = await auditGit(repo, beforeId, afterId);
  if (flag) return console.log(JSON.stringify(result, null, 2));
  const { before, after, delta } = result;
  console.log('QNX 8.0 · Committed source only · Target compatibility unknown');
  console.log(beforeId + ' → ' + afterId);
  console.log(`Files scanned ${before.summary.files} → ${after.summary.files}`);
  if (delta.incomplete) console.log('Partial comparison. Review skipped files, empty inputs and limits with --json.');
  for (const side of ['before', 'after']) {
    for (const item of result[side].skipped) console.log('Skipped ' + side + ' · ' + item.path + ' · ' + item.reason);
  }
  console.log(`${delta.added.length} added · ${delta.removed.length} no longer seen · ${delta.retained} retained`);
  for (const f of delta.added) console.log('+ ' + f.path + ':' + f.line + ' · ' + f.label + '\n  ' + f.action);
  for (const f of delta.removed) console.log('- ' + f.path + ':' + f.line + ' · ' + f.label);
  for (const { before: old, after: dep } of delta.dependencies.changed) {
    console.log('~ ' + dep.path + ':' + dep.line + ' · ' + dep.name + ' ' + (old.version ?? 'unknown') + ' → ' + (dep.version ?? 'unknown'));
  }
  console.log('Suggested probes · ' + (after.recipe?.steps.join(', ') ?? 'none'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runGitAudit(process.argv.slice(2)).catch(error => {
    console.error('QNX Hub Git audit — ' + error.message);
    process.exitCode = 2;
  });
}
