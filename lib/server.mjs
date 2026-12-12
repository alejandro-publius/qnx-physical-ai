import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { createHub, readSmall, ROOT } from './hub.mjs';
import { compileBundle } from './engine.mjs';
import { validateRecipe } from './registry.mjs';
import { zip } from './archive.mjs';
import { createReplays } from './replays.mjs';

const assets = new Map(
  Object.entries({
    '/': 'text/html',
    '/style.css': 'text/css',
    '/recipe.mjs': 'text/javascript',
    '/home.mjs': 'text/javascript',
    '/line.mjs': 'text/javascript',
    '/twin.mjs': 'text/javascript',
    '/playground.mjs': 'text/javascript',
    '/scheduler.mjs': 'text/javascript',
    '/audit.mjs': 'text/javascript',
    '/audit-ui.mjs': 'text/javascript',
    '/pack.mjs': 'text/javascript',
    '/exchange.mjs': 'text/javascript',
    '/navigation.mjs': 'text/javascript',
    '/review.mjs': 'text/javascript',
    '/sensitivity.mjs': 'text/javascript',
    '/sensitivity.css': 'text/css',
    '/fork-sensitivity.json': 'application/json',
    '/forks.mjs': 'text/javascript',
    '/fork-examples.mjs': 'text/javascript',
    '/challenge.mjs': 'text/javascript',
    '/proposal.mjs': 'text/javascript',
    '/impact.mjs': 'text/javascript',
    '/proposal-diff.mjs': 'text/javascript',
    '/review-notes.mjs': 'text/javascript',
    '/forks.css': 'text/css',
    '/proposal-diff.css': 'text/css',
    '/review-notes.css': 'text/css',
    '/fork-study.json': 'application/json',
    '/studio.mjs': 'text/javascript',
    '/portable.mjs': 'text/javascript',
    '/studio-sources.mjs': 'text/javascript',
    '/studio-case.mjs': 'text/javascript',
    '/studio-light.mjs': 'text/javascript',
    '/studio-matrix.mjs': 'text/javascript',
    '/studio-keypad.mjs': 'text/javascript',
    '/studio-climate.mjs': 'text/javascript',
    '/studio-compare.mjs': 'text/javascript',
    '/studio-climate.json': 'application/json',
    '/studio-matrix.json': 'application/json',
    '/studio-light.json': 'application/json',
    '/studio-keypad.json': 'application/json',
    '/studio-changes.json': 'application/json',
    '/studio.css': 'text/css',
    '/studio-light.css': 'text/css',
    '/studio-matrix.css': 'text/css',
    '/studio-keypad.css': 'text/css',
    '/studio-climate.css': 'text/css',
    '/studio-compare.css': 'text/css',
    '/build-log.mjs': 'text/javascript',
    '/traces.mjs': 'text/javascript',
    '/results.mjs': 'text/javascript',
    '/source-zip.mjs': 'text/javascript',
    '/build-view.mjs': 'text/javascript',
    '/trace-view.mjs': 'text/javascript',
    '/results-view.mjs': 'text/javascript',
    '/lib/evidence.mjs': 'text/javascript',
    '/project-study.json': 'application/json',
    '/i2c-study.json': 'application/json',
    '/trace-study.json': 'application/json',
    '/results-data.json': 'application/json',
    '/review.css': 'text/css',
    '/build-log.css': 'text/css',
    '/traces.css': 'text/css',
    '/results.css': 'text/css',
    '/audit.css': 'text/css',
    '/playground.css': 'text/css',
    '/twin.css': 'text/css',
    '/exchange.css': 'text/css',
    '/home.css': 'text/css',
    '/app.mjs': 'text/javascript',
    '/match.mjs': 'text/javascript',
    '/icon.svg': 'image/svg+xml',
    '/chip.svg': 'image/svg+xml',
    '/icons.mjs': 'text/javascript',
    '/install.mjs': 'text/javascript',
    '/mailbox.c': 'text/plain',
    '/replay.mjs': 'text/javascript',
    '/replay.css': 'text/css',
    '/sample-report.json': 'application/json',
    '/scheduler-study.json': 'application/json',
    '/sorter-study.json': 'application/json',
    '/demo-study.json': 'application/json',
    '/bench-study.json': 'application/json',
    '/workspace.mjs': 'text/javascript',
    '/workspace.css': 'text/css',
    '/compare.mjs': 'text/javascript',
    '/compare.css': 'text/css',
    '/case-storage.mjs': 'text/javascript',
    '/casebook.mjs': 'text/javascript',
    '/casebook.css': 'text/css',
    '/bench.mjs': 'text/javascript',
    '/bench.css': 'text/css',
    '/replay/study.mjs': 'text/javascript',
    '/replay/casebook.mjs': 'text/javascript',
    '/replay/reduce.mjs': 'text/javascript',
    '/lab/bench.mjs': 'text/javascript',
    '/replay/model.mjs': 'text/javascript',
    '/replay/transport.h': 'text/plain',
    '/replay/late-score.json': 'application/json',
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
  const replays = createReplays(options);
  const key = randomBytes(24).toString('hex');
  let comparing = false;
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
      if (req.method === 'GET' && assets.has(path)) {
        const file =
          path === '/'
            ? 'web/index.html'
            : path === '/mailbox.c'
              ? 'examples/mailbox.c'
              : path.startsWith('/replay/') || path.startsWith('/lab/') || path === '/lib/evidence.mjs'
                ? path.slice(1)
                : 'web' + path;
        let text = readSmall(join(ROOT, file), 500000);
        if (path === '/') text = text.replace('__SESSION_KEY__', key);
        res.writeHead(200, { 'Content-Type': assets.get(path) + '; charset=utf-8' });
        return res.end(text);
      }
      if (req.headers['x-qnx-hub'] !== key)
        return reply(403, { error: 'Session changed. Reload this tab.' });
      if (req.method === 'GET' && path === '/api/packs') {
        const {catalogPacks} = await import('../scripts/catalog-packs.mjs');
        return reply(200, await catalogPacks());
      }
      if (req.method === 'GET' && path === '/api/catalog') return reply(200, hub.catalog());
      if (req.method === 'GET' && path === '/api/history') return reply(200, hub.history());
      if (req.method === 'GET' && path === '/api/replay/history')
        return reply(200, await replays.history());
      if (req.method !== 'POST') return reply(404, { error: 'Unknown route.' });
      const body = await jsonBody(req);
      switch (path) {
        case '/api/proposal/run': {
          if(comparing)return reply(409,{error:'Another comparison is still running. Retry when it finishes.'});
          comparing=true;
          try {
            const {reviewProposal}=await import('./proposal-run.mjs');
            return reply(200,await reviewProposal(body,{run:true}));
          } finally {comparing=false;}
        }
        case '/api/replay/run':
          return reply(200, await replays.run(body));
        case '/api/replay/import':
          return reply(201, await replays.ingest(body));
        case '/api/replay/bundle':
        case '/api/replay/zip': {
          const bundle = replays.bundle(body);
          if (path.endsWith('bundle'))
            return reply(200, { digest: bundle.digest, workflow: bundle.workflow });
          const bytes = zip(bundle.files);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="qnx-replay.zip"',
            'Content-Length': bytes.length,
          });
          return res.end(bytes);
        }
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
