import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import {
  analyzeBuildLogs, buildGuide, redactedBuildReport, BUILD_EXAMPLE, BUILD_LOG_BYTES,
} from '../web/build-log.mjs';

const usage = `Usage: node scripts/build-log.mjs <after.log|-> [before.log] [--json]
       node scripts/build-log.mjs --example [--json]
Use - for one log on stdin. Human output shows local diagnostics. JSON omits paths and messages.`;

async function readText(stream) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes > BUILD_LOG_BYTES) throw Error('Choose a smaller log, up to 4 MiB per build.');
    chunks.push(chunk);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}

async function readLog(path) {
  if (path === '-') return readText(process.stdin);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > BUILD_LOG_BYTES)
      throw Error('Choose a regular log file up to 4 MiB.');
    return await readText(file.createReadStream({ autoClose: false }));
  } finally {
    await file.close();
  }
}

const labels = { current: 'After', new: 'New', repeated: 'Repeated', missing: 'No longer seen' };
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
function print({ after, before, delta, findings }, example) {
  console.log(example ? 'Authored example · No QNX build was run' : 'Local build log review');
  for (const [label, side] of [['Before', before], ['After', after]]) {
    if (!side) continue;
    console.log([label, count(side.errors, 'error'), count(side.warnings, 'warning'),
      count(side.duplicates, 'duplicate'), count(side.lines, 'line')].join(' · '));
    if (side.skipped) console.log(`Partial log · ${count(side.skipped, 'line')} over 8,192 characters skipped`);
  }
  if (delta)
    console.log(`${delta.new} new · ${delta.repeated} repeated · ${delta.missing} no longer seen`);
  if (!after.errors && !after.warnings) console.log('No recognized diagnostics in the current log.');
  console.log('Build outcome unknown. Check the full output and exit status.');
  for (const item of findings) {
    const { title, check, url } = buildGuide(item.code);
    const place = [item.file, item.line, item.column].filter(v => v != null).join(':');
    const side = item.status === 'missing' ? 'before' : 'after';
    const repeat = item.occurrences > 1 ? ' ×' + item.occurrences : '';
    console.log(`\n${labels[item.status]} · ${item.stage} ${item.severity}${repeat} · ${side} log line ${item.logLine}`);
    console.log((place ? place + ' · ' : '') + item.message);
    console.log('  ' + title + '\n  ' + check + '\n  ' + url);
  }
}

export async function runBuildLog(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(usage);
  const files = args.filter(arg => arg !== '--json');
  const example = files.length === 1 && files[0] === '--example';
  if (!files.length || files.length > 2 || args.length - files.length > 1 ||
      files.filter(x => x === '-').length > 1 || (!example && files.some(x => /^-./.test(x))))
    throw Error(usage);
  const logs = example ? BUILD_EXAMPLE : {
    after: await readLog(files[0]), before: files[1] ? await readLog(files[1]) : undefined,
  };
  const report = analyzeBuildLogs(logs);
  if (args.includes('--json')) console.log(JSON.stringify(redactedBuildReport(report, example), null, 2));
  else print(report, example);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runBuildLog(process.argv.slice(2)).catch(error => {
    console.error('QNX Hub build log — ' + error.message);
    process.exitCode = 2;
  });
}
