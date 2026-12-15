// Regenerate the cover from the same recorded builds and checks as the patch reviewer.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {sha} from '../twins/bench/i2c/matrix.mjs';
import {keys, file} from '../twins/bench/i2c/selection/plan.mjs';
import {withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';

const dest = new URL('../docs/review-result.svg', import.meta.url);
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--check')) {
  throw Error('Use node scripts/review-result.mjs [--check]');
}

// 33 applies the I²C changes from #3 and #13 locally. 63 also repairs the four callers.
const tree = mask => withRevision(mask, (_, src) => Object.fromEntries(keys.map(k => [file(k), src[k]])));
const review = await assessImpact(checkoutModel(), tree(33), tree(63), sha);
const {apps, before, after} = review;
const n = apps.length;
const lcd = apps.find(app => app.name === 'LCD 1602');
const fault = [lcd.before.rows[1], lcd.after.rows[1]];
// Keep the headline, column labels and example tied to their evidence.
assert.equal(review.target, 'QNX 8.0.0 x86_64');
assert.deepEqual([n, before.known, before.report, before.read, after.known, after.report, after.read, review.gained],
  [7, 7, 3, 7, 7, 7, 7, 4]);
assert.equal(apps.filter(app => app.before.rows[1].exit === 0).length, 4);
assert.deepEqual(fault.map(r => [r.cleanup, r.exit, r.next]), [[-4, 0, 73], [-4, 1, 73]]);

const lead = 'The close failed.', contrast = 'Four apps exited 0.';
const context = 'Recorded '+review.target+' guest on QEMU with simulated I²C.';
const description = [
  context, 'After the I²C service stopped, the test checked each program’s exit code and made a follow-up read.',
  'With both library changes applied locally, '+before.report+' of '+n+' reported the failed close and '+before.read+' of '+n+' reads succeeded.',
  'Adding four caller fixes brought both counts to '+n+' of '+n+'.',
  'LCD 1602 exited 0 before the fix and 1 after it. Cleanup returned −4 and the test read 73 both times.',
  'Marks from left to right represent '+apps.map(app => app.name).join(', ')+'.'
].join(' ');

const white = '#f3f7fc', secondary = '#bed1e0', cyan = '#60dff1', mint = '#76e6ba', coral = '#ff9885';
const mono = 'Menlo,Consolas,monospace';
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const lines = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" role="img" aria-labelledby="title" aria-describedby="desc" lang="en">',
  '<title id="title">QNX Hub — '+lead+' '+contrast+'</title>',
  '<desc id="desc">'+escape(description)+'</desc>',
  `<defs>
  <radialGradient id="light" cx="94%" cy="0%" r="110%">
    <stop stop-color="#0e2e41"/><stop offset="1" stop-color="#0a1420"/>
  </radialGradient>
  <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
    <circle cx="16" cy="16" r="1.1" fill="#b9e7fa" opacity=".1"/>
  </pattern>
</defs>
<rect width="1600" height="900" fill="url(#light)"/>
<rect width="1600" height="900" fill="url(#grid)"/>
<g aria-hidden="true" font-family="Helvetica Neue,Arial,Liberation Sans,Roboto,sans-serif" fill="${white}">`
];
// Keep adjacent values and icons separate even when a browser substitutes a wider typeface.
const fit = width => ` textLength="${width}" lengthAdjust="spacingAndGlyphs"`;
function text(x, y, label, size, fill, weight, spacing, width, extra = '') {
  lines.push(`<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" letter-spacing="${spacing}"${fit(width)}${extra}>${escape(label)}</text>`);
}
function rule(d) {
  lines.push(`<path d="${d}" fill="none" stroke="#325062" stroke-width="2"/>`);
}

// The seven conductors match the mark in the walkthrough.
[12, 22, 32, 42, 32, 22, 12].forEach((h, i) => {
  lines.push(`<rect x="${72 + 9*i}" y="${73 - h/2}" width="6" height="${h}" rx="3" fill="${cyan}"/>`);
});
text(150, 91, 'QNX Hub', 50, white, 700, -1.8, 210);
rule('M385 51v44');
text(416, 87, 'Patch review', 37, secondary, 500, -.8, 211);
text(1528, 83, 'QNX 8.0.0 GUEST  /  QEMU  /  SIMULATED I²C', 29, secondary, 700, 0, 663, ` text-anchor="end" font-family="${mono}"`);

lines.push(`<text x="68" y="225" font-size="86" font-weight="700" letter-spacing="-3.2"${fit(1364)}>${lead} <tspan fill="${coral}">${contrast}</tspan></text>`);
text(72, 292, 'Hub checks Git patches against recorded QNX tests of an I²C service restart.', 40, secondary, 400, -.6, 1358);

function chart(x, y, step, key) {
  const value = review[step][key];
  text(x, y+27, value+'/'+n, 77, value === n ? mint : coral, 700, 0, 112);
  apps.forEach((app, i) => {
    const pass = app[step][key];
    const box = pass ? `fill="${mint}"` : `fill="#402731" stroke="${coral}" stroke-width="3"`;
    const path = pass ? 'M-11 0l7 7 15-16' : 'M-8-8 8 8m-16 0L8-8';
    lines.push(`<g transform="translate(${x+156+52*i} ${y-3})">
  <rect x="-21" y="-28" width="42" height="56" rx="7" ${box}/>
  <path d="${path}" stroke="${pass ? '#083832' : coral}" stroke-width="5.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
</g>`);
  });
}
text(72, 396, 'Seven programs', 37, secondary, 500, -.6, 275);
text(468, 396, '2 library patches', 42, white, 700, -1, 319);
text(1038, 396, '+ 4 caller fixes', 42, white, 700, -1, 276);
lines.push(`<path d="M850 382h124m-15-15 15 15-15 15" stroke="${cyan}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`);
rule('M72 428H1528M72 571H1528M72 714H1528');
for (const [key, label, y, width] of [['report', 'Reported failure', 500, 322], ['read', 'Next read passed', 643, 353]]) {
  text(72, y+13, label, 44, white, 700, -1, width);
  chart(468, y, 'before', key);
  chart(1038, y, 'after', key);
}

lines.push(`<g transform="translate(72 773)" stroke="${cyan}" fill="none" stroke-width="3.5">
  <rect width="110" height="66" rx="6"/>
  <rect x="10" y="13" width="90" height="40" rx="3"/>
  <path d="M20 26h52M20 40h28" stroke-width="6"/>
  <path d="M10 6h90" stroke-dasharray="3 3"/>
</g>`);
text(212, 818, lcd.name, 39, cyan, 700, -.8, 173);
text(467, 818, 'Cleanup returned −4', 37, secondary, 500, -.6, 339);
text(873, 818, 'Exit 0', 39, coral, 700, -.8, 99);
lines.push(`<path d="M987 805h50m-12-12 12 12-12 12" stroke="${secondary}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`);
text(1062, 818, 'Exit 1', 39, mint, 700, -.8, 99);
text(1528, 818, 'Read stayed at 73', 37, secondary, 500, -.6, 297, ' text-anchor="end"');

lines.push('</g>', '</svg>', '');
const svg = lines.join('\n');
if (args.length) {
  if (readFileSync(dest, 'utf8') !== svg) throw Error('Stale chart. Run node scripts/review-result.mjs');
} else {
  writeFileSync(dest, svg);
}
console.log((args.length ? 'Verified' : 'Built')+' docs/review-result.svg · '+review.target+' · '+n+' programs');
