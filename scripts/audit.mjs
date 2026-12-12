import { pathToFileURL } from 'node:url';
import { auditDirectory } from '../lib/audit.mjs';
import { compareAudits } from '../web/audit.mjs';

const usage = 'Usage: node scripts/audit.mjs <directory> [baseline-directory] [--json]';
const fileCount = (n, kind = '') => n + kind + (n === 1 ? ' file' : ' files');
const location = item => item.path + ':' + item.line;
const constraint = dep => dep.version ?? '(unknown)';
const dependency = dep => dep.name + ' ' + constraint(dep) + ' · ' + dep.source + ' · ' + location(dep);

function printReport(report, delta) {
  const { summary, findings, dependencies, recipe, skipped } = report;
  console.log('QNX 8.0 portability review · Static evidence only · Target compatibility unknown');
  console.log(`${fileCount(summary.sourceFiles, ' source')} · ${fileCount(summary.buildFiles, ' build')} · ${summary.skipped} skipped`);
  console.log(`${summary.review} review · ${summary.verify} verify · ${summary.info} info`);
  if (!summary.files) console.log('No supported files found. Choose a directory with C/C++ source or build inputs.');
  if (summary.truncated) console.log('Partial report. Output limits reached. Scan smaller subtrees.');
  for (const item of skipped) console.log('Skipped ' + item.path + ' · ' + item.reason);
  for (const item of findings) {
    console.log('\n' + item.priority.toUpperCase() + ' ' + location(item) + ' · ' + item.label +
      (item.conditional ? ' (conditional)' : ''));
    console.log('  ' + item.detail + '\n  ' + item.action);
  }
  if (dependencies.length) {
    console.log('\nDeclared requirements · resolved versions unknown');
    for (const dep of dependencies) console.log('  ' + dependency(dep));
  }
  console.log('\nSuggested probes · ' + (recipe?.steps.join(', ') ?? 'none'));
  if (recipe) console.log(`  Matches in ${fileCount(summary.probeFiles)} · --json includes sampled call sites and file counts per probe`);
  if (delta) {
    console.log(`\nSince baseline · ${delta.added.length} new · ${delta.removed.length} no longer seen · ${delta.retained} retained`);
    if (delta.incomplete) console.log('Partial comparison. Check skipped inputs and limits on both sides with --json.');
    for (const item of delta.added) console.log('+ ' + location(item) + ' · ' + item.label);
    for (const item of delta.removed) console.log('- ' + location(item) + ' · ' + item.label);
    for (const dep of delta.dependencies.added) console.log('+ ' + dependency(dep));
    for (const dep of delta.dependencies.removed) console.log('- ' + dependency(dep));
    for (const { before, after } of delta.dependencies.changed) {
      console.log('~ ' + location(after) + ' · ' + after.name + ' ' + constraint(before) + ' → ' + constraint(after));
    }
  }
}

export async function runAudit(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(usage);
  const dirs = args.filter(arg => arg !== '--json');
  if (!dirs.length || dirs.length > 2 || args.length - dirs.length > 1 || dirs.some(dir => dir.startsWith('-'))) {
    throw new Error(usage);
  }
  const after = await auditDirectory(dirs[0]);
  const before = dirs[1] ? await auditDirectory(dirs[1]) : null;
  const delta = before && compareAudits(before, after);
  if (args.includes('--json')) console.log(JSON.stringify(delta ? { before, after, delta } : after, null, 2));
  else printReport(after, delta);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runAudit(process.argv.slice(2)).catch(error => {
    console.error('QNX Hub audit — ' + error.message);
    process.exitCode = 2;
  });
}
