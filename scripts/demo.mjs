// Write a standalone, offline HTML workbench to stdout. No code or paths from a case are embedded.
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { runReplay, verifyReplay } from '../replay/evidence.mjs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const scenario = JSON.parse(read('replay/late-score.json'));
import { catalogPacks } from './catalog-packs.mjs';
const recordings = {
  packs: await catalogPacks(),
  sorter: JSON.parse(read('web/sorter-study.json')),
  scheduler: JSON.parse(read('web/scheduler-study.json')),
  displayLab: JSON.parse(read('web/sample-report.json')),
  study: JSON.parse(read('web/demo-study.json')),
  campaign: JSON.parse(read('web/bench-study.json')),
};
for (const consumer of ['scoreboard', 'platform']) {
  const run = async (mode) => verifyReplay(await runReplay(scenario, consumer, mode, 'host'));
  const legacy = await run('legacy'),
    fixed = await run('fixed');
  if (legacy.firstMismatch !== 5 || !fixed.passed) throw Error('Demo outcomes changed.');
  recordings[consumer] = { legacy, fixed, source: 'recording' };
}

import { offlineKit } from './offline-kit.mjs';
const kit = await offlineKit();
const inline = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

// Resolve the same first-party modules as the live page, using private scopes
// for named imports. Reject unrecognized declarations instead of leaving a
// broken file that would need a web server to finish loading.
const linked = new Map(),
  active = new Set(),
  code = [];
function link(file) {
  if (linked.has(file)) return linked.get(file);
  if (active.has(file) || !/^(web|lab|replay)\/[\w-]+\.mjs$/.test(file))
    throw Error('Invalid demo module ' + file);
  active.add(file);
  const names = [];
  const body = read(file)
    .replace(/^import\s*\{([\w\s,]+)\}\s*from\s*['"]([.\w\/-]+)['"];?/gm, (_, list, ref) => {
      const dep = link(posix.join(posix.dirname(file), ref));
      return 'const {' + list.replace(/\s+as\s+/g, ': ') + '} = ' + dep + ';';
    })
    .replace(/^export ((?:async )?(?:function|const) (\w+))/gm, (_, decl, name) => {
      names.push(name);
      return decl;
    });
  if (/^(?:import |export (?!QNXHUB_SSH=))|<\/script/im.test(body))
    throw Error('Unsupported declaration in ' + file);
  active.delete(file);
  if (file === 'web/app.mjs') return body;
  if (!names.length) throw Error('No exports in ' + file);
  const id = 'bundle' + linked.size;
  linked.set(file, id);
  code.push('const ' + id + ' = (() => {\n' + body + '\nreturn {' + names.join(',') + '};\n})();');
  return id;
}
const portable = link('web/portable.mjs');
const app = link('web/app.mjs');
if (!app.includes('const standalone = null;')) throw Error('Missing standalone entry.');
const start = app.replace(
  'const standalone = null;',
  () => `const offlineKit = ${inline(kit)};
const hostRecordings = ${inline(recordings)};
const standalone = {recordings:hostRecordings, example:offlineKit.example,
  request:(path,body)=>${portable}.offlineRequest(offlineKit,path,body)};`,
);
const svg = (name) =>
  'data:image/svg+xml;base64,' + Buffer.from(read('web/' + name + '.svg')).toString('base64');
const html = read('web/index.html')
  .replace(
    '<meta name="hub-session" content="__SESSION_KEY__" />',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`,
  )
  .replaceAll('/icon.svg', svg('icon'))
  .replace(
    /<link rel="stylesheet" href="\/([\w-]+\.css)" \/>/g,
    (_, file) => '<style>' + read('web/' + file).replaceAll('/chip.svg', svg('chip')) + '</style>',
  )
  .replace('<script type="module" src="/app.mjs"></script>', '')
  .replace('<body>', '<body class="ws-demo">')
  .replace(
    '<a href="#codelab">Getting started ↗</a>',
    '<span>Offline demo · Host recordings and simulations</span>',
  )
  .replace(
    '</body>',
    () => '<script type="module">\n' + code.join('\n') + '\n' + start + '\n</script></body>',
  );
console.log(html);
