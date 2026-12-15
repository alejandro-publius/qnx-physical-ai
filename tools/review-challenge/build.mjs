// A single local HTML file. Embed the same functions and guest rows as the CLI.
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';
import {kitSource,makeKit} from './kit.mjs';
import {appendFiles} from '../../web/append.mjs';
import {recoveryComparison,recoveryNote,recoveryPatch} from '../../twins/bench/i2c/recovery/compare.mjs';
import {checkConsole} from '../../twins/bench/i2c/recovery/review.mjs';
import {readEvidence} from './evidence.mjs';
import {createReview} from './engine.mjs';
import {audit} from './audit.mjs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const target = '../../QNX-Hub-Challenge.html';
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--check')) throw Error('Use build.mjs [--check]');

const data = readEvidence();
audit(data, createReview(data));
const markup = read('index.html');
const style = read('style.css');
const ui = read('ui.mjs');
for (const slot of ['<!--STYLE-->','<!--SCRIPT-->']) {
  if (markup.split(slot).length !== 2) throw Error('Expected exactly one ' + slot);
}
if (!style.trim() || !ui.trim()) throw Error('Missing challenge styles or interaction.');
const source = [
  '"use strict";',
  'try {',
  String(recoveryComparison),String(recoveryNote),String(recoveryPatch),String(appendFiles),String(makeKit),
  'const files = ' + JSON.stringify(kitSource()).replaceAll('<','\\u003c') + ';',
  'const review = (() => {',
  String(checkConsole),String(createReview),
  'return createReview(' + JSON.stringify(data).replaceAll('<','\\u003c') + ');',
  '})();',
  'const downloadKit = comparison => makeKit(review,files,comparison);',
  ui,
  '} catch (error) {',
  '  document.body.textContent = "Unable to open the recorded comparison. " + error.message;',
  '  throw error;',
  '}'
].join('\n');
new Script(source);
if (/<\/script/i.test(source) || /<\/style/i.test(style)) throw Error('Unsafe inline markup.');
const hash = text => "'sha256-" + createHash('sha256').update(text.replaceAll('\r\n','\n')).digest('base64') + "'";
const policy = "default-src 'none'; script-src " + hash('\n'+source+'\n') + "; style-src " + hash('\n'+style) +
  "; base-uri 'none'; form-action 'none'; connect-src 'none'";
const page = markup.replace('<!--STYLE-->', () =>
  '<meta http-equiv="Content-Security-Policy" content="'+policy+'">\n  <style>\n'+style+'</style>')
  .replace('<!--SCRIPT-->', () => '<script>\n'+source+'\n</script>');
if (args.length) {
  if (read(target) !== page) throw Error('Stale challenge. Run node tools/review-challenge/build.mjs');
  console.log('Verified QNX-Hub-Challenge.html and its embedded recordings.');
} else {
  writeFileSync(new URL(target, import.meta.url), page);
  console.log('Built QNX-Hub-Challenge.html');
}
