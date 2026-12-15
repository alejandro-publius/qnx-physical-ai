'use strict';
// node tools/tour/build.cjs tools/portable/QNX-Hub-Offline.html QNX-Hub-Guided-Tour.html
// Only the bootstrap gets an extra script. No app scripts or internal CSPs change.
const { readFileSync, writeFileSync, existsSync, statSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const [, , source, destination] = process.argv;
assert(source && destination, 'Supply the original offline HTML and a separate output name.');
if (existsSync(destination)) {
  const a = statSync(source), b = statSync(destination);
  assert(a.dev !== b.dev || a.ino !== b.ino, 'The input must remain unchanged.');
}
const html = readFileSync(source,'utf8');
const sha = code => "'sha256-" + createHash('sha256').update(code).digest('base64') + "'";
const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
const loader = html.match(/<script>([\s\S]+)<\/script><\/body><\/html>\s*$/)?.[1];
assert(loader?.includes('function launch(workspace,review)') && csp?.includes(sha(loader)), 'Expected the intact offline Hub bootstrap.');
assert(csp.includes("connect-src 'none'") && !/script-src[^;]*'(unsafe-inline|unsafe-eval)'/.test(csp));
const script = readFileSync(resolve(__dirname, 'tour.js'), 'utf8').replace(/\r\n?/g, '\n');
assert(!/<\/script/i.test(script));
new (require('node:vm').Script)(script);
const updated = csp.replace('script-src ', 'script-src ' + sha(script) + ' ');
const result = html.replace(csp, updated).replace(/<\/body><\/html>\s*$/, () => '<script>' + script + '</script></body></html>');
assert(result.includes('<script>' + loader + '</script>'));
writeFileSync(destination, result, {mode:0o600});
console.log('Created', destination, Buffer.byteLength(result), 'bytes. Original loader and inner documents unchanged.');
