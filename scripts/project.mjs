import { parseArgs, isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { auditGit } from '../lib/audit-git.mjs';
import { auditDirectory } from '../lib/audit.mjs';
import { compareAudits } from '../web/audit.mjs';
import { collectStudy } from './results-data.mjs';
import { readSmall } from '../lib/files.mjs';
import { compareTraces, TRACE_BYTES } from '../web/traces.mjs';
import { analyzeBuildLogs, redactedBuildReport, BUILD_LOG_BYTES } from '../web/build-log.mjs';

export const usage = `node scripts/demo.mjs [--review | --studio | --forks] [--out NEW.html]
  [--git REPO --from FULL_ID --to FULL_ID | --before DIR --after DIR]
  [--name TITLE] [--campaign DIR [--pin SHA256]]
  [--before-csv OLD.csv --after-csv NEW.csv]
  [--before-log OLD.log --after-log NEW.log]
Use --forks for change requests, --studio to open the four-device Hardware lab, or --review to start with the official sample comparison. Source options
open your own project review. The output includes relative file names,
declared requirements, matching identifiers and any supplied CSV values
and campaign reports. Build logs are summarized without messages or paths.
Review the HTML locally before sharing. No source project is executed.`;

const options = Object.fromEntries(
  [
    'out',
    'git',
    'from',
    'to',
    'before',
    'after',
    'name',
    'campaign',
    'pin',
    'before-csv',
    'after-csv',
    'before-log',
    'after-log',
  ].map((key) => [key, { type: 'string' }]),
);
options.review = { type: 'boolean' };
options.forks = { type: 'boolean' };
options.studio = { type: 'boolean' };

export function demoArgs(args) {
  const { values, tokens } = parseArgs({ args, options, tokens: true });
  const seen = new Set();
  for (const token of tokens) {
    if (
      token.kind !== 'option' ||
      seen.has(token.name) ||
      (token.value !== undefined && !token.value.trim())
    )
      throw Error('Use each named option at most once with a nonempty value.');
    seen.add(token.name);
  }
  if (values.out && !/\.html?$/i.test(values.out)) throw Error('Use an HTML output filename.');
  const repo = values.git || values.from || values.to,
    folders = values.before || values.after;
  if (values.forks && (repo || folders || values.review || values.studio)) throw Error('Choose Change requests or another landing page.');
  if (values.studio && (repo || folders || values.review)) throw Error('Choose Hardware lab or a source review.');
  if (repo && folders) throw Error('Choose two commits or two folders.');
  if (repo && !(values.git && values.from && values.to))
    throw Error('Provide --git, --from and --to together.');
  if (folders && !(values.before && values.after))
    throw Error('Provide --before and --after together.');
  if (values.pin && (!values.campaign || !/^[a-f0-9]{64}$/.test(values.pin)))
    throw Error('A pin requires a campaign and a lowercase SHA-256 digest.');
  for (const kind of ['log', 'csv']) {
    if (!!values['before-' + kind] !== !!values['after-' + kind])
      throw Error('Supply both --before-' + kind + ' and --after-' + kind + '.');
  }
  if (
    !repo &&
    !folders &&
    (values.name || values.campaign || values['before-csv'] || values['before-log'])
  )
    throw Error('Choose the two project revisions for this review.');
  if (values.name && (/[\p{Cc}\p{Cf}\p{Cs}]/u.test(values.name) || values.name.length > 96))
    throw Error('Use a short plain-text title up to 96 characters.');
  return values;
}

export async function projectFor(options) {
  if (!options.git && !options.before) return undefined;
  const title = options.name || 'Local source review';
  const { before, after } = options.git
    ? await auditGit(options.git, options.from, options.to)
    : {
        before: await auditDirectory(options.before),
        after: await auditDirectory(options.after),
      };
  const review = { title, before, after, refs: options.git ? [options.from, options.to] : null };
  if (options['before-log'])
    review.logs = redactedBuildReport(
      analyzeBuildLogs({
        before: readSmall(options['before-log'], BUILD_LOG_BYTES),
        after: readSmall(options['after-log'], BUILD_LOG_BYTES),
      }),
    );
  if (options['before-csv']) {
    const pair = {
      before: readSmall(options['before-csv'], TRACE_BYTES),
      after: readSmall(options['after-csv'], TRACE_BYTES),
    };
    compareTraces(pair.before, pair.after);
    review.pair = pair;
  }
  if (options.campaign) {
    const result = await collectStudy(options.campaign, options.pin);
    review.campaign = result.study;
  }
  return review;
}

// Check that the checked-in example is exactly what Git returned, including
// file-level locations, paths, bounds, and suggested workflow fields.
export function checkProject(gitReport) {
  const reference = JSON.parse(
    readFileSync(new URL('../web/project-study.json', import.meta.url), 'utf8'),
  );
  const [oldId, newId] = reference.refs;
  const expected = {
    revisions: { before: oldId, after: newId },
    before: reference.before,
    after: reference.after,
    delta: compareAudits(reference.before, reference.after),
  };
  if (!isDeepStrictEqual(gitReport, expected))
    throw Error('The built-in project differs from the pinned Git comparison.');
  return expected.delta;
}
