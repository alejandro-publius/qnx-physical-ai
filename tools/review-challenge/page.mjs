import {readSmall} from '../../lib/files.mjs';

// Use the standalone document verbatim apart from the link back to Hub.
// Its inline script and style retain the exact hashes checked by the build.
export function challengePage() {
  const page = readSmall(new URL('../../QNX-Hub-Challenge.html', import.meta.url), 2 * 1024 * 1024);
  const policy = page.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  const brand = '<strong>QNX Hub</strong>';
  if (!policy || !page.includes(brand)) throw Error('Rebuild QNX-Hub-Challenge.html.');
  const html = page.replace(brand, '<a href="/#home" aria-label="QNX Hub home">QNX Hub</a>');
  return {html, policy:policy + "; frame-ancestors 'none'; object-src 'none'"};
}
