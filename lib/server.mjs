import { exchange } from './changes.mjs';
import { campaign } from './campaign.mjs';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { createHub, readSmall, ROOT } from './hub.mjs';
import { compileBundle } from './engine.mjs';
import { validateRecipe } from './registry.mjs';
import { createLab } from './lab.mjs';
import { editorLink, extensionZip } from './companion.mjs';
import { zip } from './archive.mjs';
import { releaseData, releaseKit } from './release.mjs';

const assets = new Map(
  Object.entries({
    '/': 'text/html',
    '/style.css': 'text/css',
    '/app.mjs': 'text/javascript',
    '/directory.mjs': 'text/javascript',
    '/projects.json': 'application/json',
    '/tools/probe-matrix/sources.json': 'application/json',
    '/listing-view.mjs': 'text/javascript',
    '/source-checks.mjs': 'text/javascript',
    '/repair-model.mjs': 'text/javascript',
    '/repair-view.mjs': 'text/javascript',
    '/repair.css': 'text/css',
    '/project-map.mjs': 'text/javascript',
    '/project-model.mjs': 'text/javascript',
    '/cockpit.json': 'application/json',
    '/pulse-lab.mjs': 'text/javascript',
    '/pulse-lab.css': 'text/css',
    '/pulse-observations.json': 'application/json',
    '/source-graph.mjs': 'text/javascript',
    '/map-window.mjs': 'text/javascript',
    '/project-map.css': 'text/css',
    '/packages.mjs': 'text/javascript',
    '/package-index.json': 'application/json',
    '/packages.css': 'text/css',
    '/append.mjs': 'text/javascript',
    '/twins/bench/i2c/checkout/diff.mjs': 'text/javascript',
    '/twins/bench/i2c/checkout/judge.mjs': 'text/javascript',
    '/twins/bench/i2c/checkout/impact.mjs': 'text/javascript',
    '/twins/bench/i2c/checkout/return.mjs': 'text/javascript',
    '/qnx-resources.mjs': 'text/javascript',
    '/directory-view.mjs': 'text/javascript',
    '/directory.css': 'text/css',
    '/community.mjs': 'text/javascript',
    '/ports.mjs': 'text/javascript',
    '/port-review.mjs': 'text/javascript',
    '/port-junit.mjs': 'text/javascript',
    '/port-gate.mjs': 'text/javascript',
    '/port-recheck.mjs': 'text/javascript',
    '/port-history.mjs': 'text/javascript',
    '/port-cases.mjs': 'text/javascript',
    '/port-reruns.mjs': 'text/javascript',
    '/port-decision.mjs': 'text/javascript',
    '/port-observations.mjs': 'text/javascript',
    '/port-review.css': 'text/css',
    '/port-upstream.mjs': 'text/javascript',
    '/port-batch.mjs': 'text/javascript',
    '/port-batch.css': 'text/css',
    '/port-catalog.mjs': 'text/javascript',
    '/port-report.mjs': 'text/javascript',
    '/port-match.mjs': 'text/javascript',
    '/port-references.mjs': 'text/javascript',
    '/stream-check.mjs': 'text/javascript',
    '/ports.css': 'text/css',
    '/community.css': 'text/css',
    '/match.mjs': 'text/javascript',
    '/probe-timing.mjs': 'text/javascript',
    '/probe-records.mjs': 'text/javascript',
    '/probe-view.mjs': 'text/javascript',
    '/icon.svg': 'image/svg+xml',
    '/chip.svg': 'image/svg+xml',
    '/icons.mjs': 'text/javascript',
    '/install.mjs': 'text/javascript',
    '/mailbox.c': 'text/plain',
    '/helix.svg': 'image/svg+xml',
    '/genome.css': 'text/css',
    '/patch.html': 'text/html',
    '/review-return.mjs': 'text/javascript',
    '/patch.mjs': 'text/javascript',
    '/patch.css': 'text/css',
    '/release.html': 'text/html',
    '/release/view.mjs': 'text/javascript',
    '/release/model.mjs': 'text/javascript',
    '/release/view.css': 'text/css',
    '/twins.html': 'text/html',
    '/twins.js': 'text/javascript',
    '/twins.css': 'text/css',
    '/genome.mjs': 'text/javascript',
    '/genome/model.mjs': 'text/javascript',
    '/genome/trace.mjs': 'text/javascript',
    '/genome/coordinates.mjs': 'text/javascript',
    '/genome/relay.c': 'text/plain',
  }),
);

async function jsonBody(req) {
  if (req.headers['content-type'] !== 'application/json') throw new Error('Expected JSON.');
  const chunks = [];
  let size = 0;
  for await (const part of req) {
    if ((size += part.length) > 65536) throw new Error('Request exceeds 64 KiB.');
    chunks.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new Error('Invalid JSON.');
  }
}

// Local by design. No endpoint receives source code, runs a user command, writes a user path,
// publishes to a remote service, or accepts executable workflow snippets.
export function hubServer(options = {}) {
  const hub = createHub(options);
  const editor = editorLink();
  const reviews = exchange(hub);
  let repairKit;
  const lab = createLab(options);
  const key = randomBytes(24).toString('hex');
  const server = createServer({ requestTimeout: 10000, headersTimeout: 7000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
    );
    const reply = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };
    const port = req.socket.localPort;
    const host = req.headers.host;
    if (
      !['127.0.0.1:' + port, 'localhost:' + port].includes(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      (req.headers['sec-fetch-site'] &&
        !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
    )
      return reply(403, { error: 'Open the local hub directly.' });
    try {
      const path = req.url.split('?')[0];
      if (req.method === 'GET' && path === '/select.html') {
        const html = readSmall(join(ROOT,'QNX-Hub-Review.html'), 3*1024*1024);
        const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
        if(!policy) throw Error('Offline viewer missing its policy.');
        res.setHeader('Content-Security-Policy', policy[1]+"; frame-ancestors 'none'; object-src 'none'");
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
        return res.end(html);
      }
      if (req.method === 'GET' && path === '/trace.html') {
        const { tracePage } = await import('./trace.mjs');
        const { html, policy } = tracePage();
        res.setHeader('Content-Security-Policy', policy);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }
      if (req.method === 'GET' && path === '/priority.html') {
        const { priorityPage } = await import('./priority.mjs');
        const { html, policy } = priorityPage(true);
        res.setHeader('Content-Security-Policy', policy);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }
      if (req.method === 'GET' && path === '/pulse.html') {
        const { pulsePage } = await import('./pulse.mjs');
        const { html, policy } = pulsePage(true);
        res.setHeader('Content-Security-Policy', policy);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }
      if (req.method === 'GET' && path === '/receiver.html') {
        const { receiverPage } = await import('./receiver.mjs');
        const { html, policy } = receiverPage(true);
        res.setHeader('Content-Security-Policy', policy);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }
      if (req.method === 'GET' && path === '/challenge.html') {
        const { challengePage } = await import('../tools/review-challenge/page.mjs');
        const { html, policy } = challengePage();
        res.setHeader('Content-Security-Policy', policy);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }
      if (req.method === 'GET' && assets.has(path)) {
        const file =
          path.startsWith('/twins/bench/i2c/checkout/') || path==='/tools/probe-matrix/sources.json' ? path.slice(1) :
          path === '/review-return.mjs' ? 'twins/bench/i2c/review-return.mjs' :
          path === '/'
            ? 'web/index.html'
            : path === '/mailbox.c'
              ? 'examples/mailbox.c'
              : path.startsWith('/genome/')
                ? path.slice(1)
                : 'web' + path;
        let text = readSmall(join(ROOT, file), path === '/twins.js' ? 2500000 : 500000);
        if (path === '/twins.html') {
          // The twin viewer uses its own embedded render previews, never external images.
          res.setHeader('Content-Security-Policy',
            "default-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; object-src 'none'");
        }
        if (path === '/' || path === '/release.html' || path === '/patch.html') text = text.replace('__SESSION_KEY__', key);
        res.writeHead(200, { 'Content-Type': assets.get(path) + '; charset=utf-8' });
        return res.end(text);
      }
      if (req.method === 'POST' && path === '/api/editor/focus' && !req.headers.origin)
        return reply(200,editor.receive(req.headers['x-hub-pair'],await jsonBody(req)));
      if (req.headers['x-qnx-hub'] !== key)
        return reply(403, { error: 'Session changed. Reload this tab.' });
      if (req.method === 'GET' && path === '/api/companion.vsix') {
        const vsix=await extensionZip();
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':vsix.length,
          'Content-Disposition':'attachment; filename="QNX-Hub-Companion.vsix"'});
        return res.end(vsix);
      }
      if (req.method === 'GET' && path === '/api/comparisons') {
        const {comparisons}=await import('./reproduce.mjs');
        return reply(200,await comparisons());
      }
      if (req.method === 'GET' && path === '/api/port-baselines') {
        const { portBaselines } = await import('./port-kits.mjs');
        return reply(200, portBaselines());
      }
      if (req.method === 'GET' && /^\/api\/ports\/[a-z]+$/.test(path)) {
        const { portKit } = await import('./port-kits.mjs');
        return reply(200, portKit(path.slice('/api/ports/'.length)));
      }
      // Keep the CLI and portable workflows independent of the optional C samples.
      if (req.method === 'GET' && path === '/api/address') {
        const { reviewAddress } = await import('../runtime/address/study.mjs');
        return reply(200, await reviewAddress());
      }
      if (req.method === 'GET' && path === '/api/guard') {
        res.writeHead(200, {'Content-Type':'text/plain', 'Content-Disposition':'attachment; filename="guard.mjs"'});
        return res.end(readSmall(join(ROOT,'runtime/replay/guard.mjs')));
      }
      if (req.method === 'GET' && path === '/api/patch') {
        const { patchReport } = await import('./patch.mjs');
        return reply(200, patchReport());
      }
      if (req.method === 'GET' && path === '/api/patch/kit') {
        const { patchKit } = await import('./patch.mjs');
        const file = patchKit();
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': file.length,
          'Content-Disposition': 'attachment; filename="QNX-Patch-Check.zip"' });
        return res.end(file);
      }
      if (req.method === 'GET' && path === '/api/replay') return reply(200, releaseData());
      if (req.method === 'GET' && path === '/api/replay/kit') {
        const file = releaseKit();
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': file.length,
          'Content-Disposition': 'attachment; filename="QNX-Release-Replay.zip"' });
        return res.end(file);
      }
      if (req.method === 'GET' && path === '/api/community') {
        const evidence = options.registry ? {entries: []} : await campaign(hub);
        return reply(200, { ...evidence, ...await reviews.list() });
      }
      if (req.method === 'GET' && path === '/api/repairs') {
        const {repairStore,repairLibrary}=await import('./repairs.mjs');
        const library=repairLibrary();
        return reply(200,{library,...await repairStore(hub).read(library),portable:false});
      }
      if (req.method === 'GET' && path === '/api/repairs/kit') {
        const {selectionData}=await import('./selection.mjs');
        repairKit ??= selectionData().kit;
        res.writeHead(200,{'Content-Type':'application/zip'});
        return res.end(repairKit);
      }
      if (req.method === 'GET' && path === '/api/catalog') {
        const catalog=hub.catalog();
        try {
          const head=await hub.sampleHead();
          if(head)catalog.sampleRelease=head;
        } catch {
          // Keep unrelated workflows available. Opening the affected
          // project or accepting a new release still requires full review.
          catalog.sampleError='Local sample history could not be verified. Run node hub.mjs repairs to inspect it.';
        }
        return reply(200,catalog);
      }
      if (req.method === 'GET' && path === '/api/history') return reply(200, hub.history());
      if (req.method === 'GET' && path === '/api/genome/history')
        return reply(200, await lab.history());
      if (req.method !== 'POST') return reply(404, { error: 'Unknown route.' });
      const body = await jsonBody(req);
      switch (path) {
        case '/api/editor':
          return reply(200,editor.control(body,port));
        case '/api/comparisons/run': {
          const {repeatComparison}=await import('./reproduce.mjs');
          return reply(200,await repeatComparison(body));
        }
        case '/api/comparisons/source': {
          const {inspectPublicFile}=await import('../tools/probe-matrix/sources.mjs');
          return reply(200,await inspectPublicFile(body));
        }
        case '/api/repairs/accept': {
          const {repairStore}=await import('./repairs.mjs');
          return reply(201,await repairStore(hub).acceptKnown(body));
        }
        case '/api/genome/run':
          return reply(200, await lab.run(body));
        case '/api/genome/import':
          return reply(201, await lab.ingest(body));
        case '/api/genome/bundle':
        case '/api/genome/zip': {
          const bundle = await lab.bundle(body);
          if (path.endsWith('bundle')) return reply(200, bundle);
          const archive = zip(bundle.files);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="genome-lab.zip"',
            'Content-Length': archive.length,
          });
          return res.end(archive);
        }
        case '/api/patch/run': {
          if (req.url !== path) return reply(400, { error: 'This check accepts no options.' });
          const { repeatPatch } = await import('./patch.mjs');
          return reply(200, await repeatPatch(body));
        }
        case '/api/changes/prepare':
          return reply(200, await reviews.inspect(await reviews.prepare(body)));
        case '/api/changes/inspect':
          return reply(200, await reviews.inspect(body.change));
        case '/api/changes/accept':
          return reply(201, await reviews.accept(body.change));
        case '/api/run':
          return reply(200, await hub.run(body.recipe));
        case '/api/review':
          return reply(201, hub.review(body.review));
        case '/api/publish':
          return reply(201, hub.publish(body.recipe));
        case '/api/validate':
          return reply(200, validateRecipe(body.recipe));
        case '/api/import':
          return reply(201, await hub.ingest(body.report, body.recipe));
        case '/api/compare':
          return reply(200, await hub.compare(body.before, body.after));
        case '/api/bundle':
        case '/api/zip': {
          const bundle = await compileBundle(validateRecipe(body.recipe), body.target);
          if (path === '/api/bundle') return reply(200, bundle);
          const archive = zip(bundle.files);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="qnx-hub.zip"',
            'Content-Length': archive.length,
          });
          return res.end(archive);
        }
        default:
          return reply(404, { error: 'Unknown route.' });
      }
    } catch (e) {
      reply(400, { error: e.message || 'Unexpected error.' });
    }
  });
  return server;
}
