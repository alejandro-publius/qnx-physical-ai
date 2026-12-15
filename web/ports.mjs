import { upstream } from './port-upstream.mjs';
import { references } from './port-references.mjs';
import { ports, indexUrl } from './port-catalog.mjs';
import { matchPorts, PORT_LIMITS } from './port-match.mjs';
import { checkReport, reportLimit } from './port-report.mjs';
import { mountStreamCheck } from './stream-check.mjs';

export const libraryProjects = ports.map(p => ({
  name: p.name, description: p.description, host: true, native: true, qemu: true, library: true, url: '#project/' + p.id,
  label: 'C · QNX 8.0.0 · x86_64 QEMU · Host test',
  keywords: [p.keywords, p.id, p.packageName, p.revision, p.consumer, p.license, 'library libraries open source qnx-ports', ...Object.values(p.packages)].join(' '),
  aliases: [p.id, p.name.toLowerCase()],
}));

const titles = {
  sqlite: 'Keep each reading with its event',
  zlib: 'Wait for the complete batch',
  libpng: 'Check the image before drawing it',
  curl: 'Resolve a redirect against the original request',
};
const findings = {
  sqlite: 'The first write left an event without a reading. Rolling back both writes removed the orphan. Retrying the event twice stored one complete record.',
  zlib: 'The first consumer published 12 bytes from an incomplete batch. The second waited for the stream to finish. Both delivered all 18 bytes from the complete batch.',
  libpng: 'The decoder read all six pixels before it reached the missing end marker. Waiting for the final chunk kept the incomplete image off the display.',
  curl: 'Resolving a relative path from the server root dropped the request directory. Supplying the full request URL preserved it. This check makes no network requests.',
};
const columns = {
  sqlite: [['case', 'Write'], ['events', 'Events'], ['readings', 'Readings'], ['orphans', 'Orphans'], ['complete', 'Complete']],
  zlib: [['case', 'Batch'], ['before_bytes', 'Publish as read'], ['after_bytes', 'Wait for validation']],
  libpng: [['case', 'Image'], ['before_pixels', 'Drawn by row'], ['after_pixels', 'After validation']],
  curl: [['case', 'Location'], ['before_path', 'From origin'], ['after_path', 'From request URL']],
};
const names = {
  baseline: 'Separate writes', rollback: 'Rollback', retry: 'Retry', redelivery: 'Duplicate', valid: 'Complete',
  truncated: 'Truncated', corrupt_tail: 'Bad checksum', relative: 'board.bin', root: '/board.bin', parent: '../stable/board.bin',
};
const href = id => '#project/' + id;
const external = (url, text) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
const listing = (p, arch) => external(indexUrl(p, arch), p.packages[arch] || 'Not listed');
const crumb = `<a href="#registry">Marketplace</a><span>/</span>`;
const exampleLabel = 'QNX 8.0.3 · Package indexes checked Dec 14, 2026';
const archiveLabel = report => (report.system === 'Darwin' ? 'macOS' : report.system) + ' · ' +
  (report.arch === 'aarch64' ? 'ARM64' : report.arch);

export function libraryUI({ main, h, I, chooseFile, request, download, openResults }) {
  // Keep source, filenames and returned logs out of persistent browser storage.
  let matches = null, demo = null, scan = 0;
  const checked = new Map();

  function matchLinks(rows) {
    return rows.map(hit => `<a class="port-hit" href="${href(hit.id)}">
      ${I('repo', 16)} <span><b>${ports.find(p => p.id === hit.id).name}</b>
      <small>${h(hit.path)} · line ${hit.line} · ${h(hit.token)}</small></span>${I('arrow', 15)}</a>`).join('');
  }

  function directory() {
    document.title = 'Open source libraries · QNX Hub';
    main.innerHTML = `<article class="port-page" id="libraries">
      <div class="e-trail">${crumb} Libraries</div>
      <header><h1>Open source libraries</h1>
        <p>Find the libraries your project uses. Compare QNX package versions and see how the same C tests ran on QNX and macOS.</p>
        <a class="port-cross" href="#packages">Search QNX packages by CPU and release ${I('arrow',15)}</a>
        <a class="port-cross" href="#port-review">Compare results from two projects ${I('arrow',15)}</a>
      </header>
      <section class="port-search">
        <div class="port-actions">
          <button class="blue" type="button" id="port-select">${I('folder',16)} Choose source files</button>
          <button type="button" id="port-example">Try OpenCV</button>
          <button type="button" id="port-clear" class="plain" hidden>Clear</button>
        </div>
        <p class="port-caption">Choose C, C++, CMake or Make files. Hub checks references in this tab without running or uploading your code.</p>
        <div id="port-example-code" hidden>
          <div class="port-actions">
            <label for="port-ref">Recorded source check</label>
            <select id="port-ref">${Object.entries(references).map(([id,r]) =>
              `<option value="${id}">${h(r.label)}</option>`).join('')}</select>
          </div>
          <div id="port-source"></div>
        </div>
        <p id="port-status" role="status"></p>
      </section>
      <div class="port-table"><table><caption>${exampleLabel}</caption>
        <thead><tr><th scope="col">Library</th><th scope="col">Referenced by</th><th scope="col">x86_64</th><th scope="col">AArch64</th></tr></thead>
        <tbody id="port-rows"></tbody>
      </table></div>
      <div class="port-actions port-compare">
        <div><strong>12 of 12 cases passed on QNX 8.0.0</strong>
          <p class="port-caption">Four library tests ran in one x86_64 QEMU guest. The package indexes above cover QNX 8.0.3.</p></div>
        <button type="button" id="port-batch-open">Check results</button>
      </div>
      <details class="port-details"><summary>How matching works</summary>
        <p>Hub recognizes headers, link flags and common CMake declarations for these four libraries. It shows the first reference per library and skips comments. Macros, indirect dependencies and build conditions can change the result.</p>
        <p>Choose up to 100 files of at most 1 MiB each and 4 MiB total. Clear the results to forget the matched filenames.</p>
        <p>In a checkout, run the same check from the command line. Add <code>--strict</code> to flag missing packages, revision differences or no matches.</p>
        <pre>node ports/inspect.mjs --arch aarch64 CMakeLists.txt</pre>
      </details>
    </article>`;
    const root = main.querySelector('#libraries');
    const get = id => root.querySelector('#port-' + id);
    function refresh() {
      get('clear').hidden = matches === null;
      get('example-code').hidden = !demo;
      get('example').hidden = Boolean(demo);
      const ref = references[demo];
      if (ref) {
        get('ref').value = demo;
        get('source').innerHTML = `<p>View ${external(ref.url, h(ref.path))} on GitHub.</p>
          <details class="port-reference"><summary>Reproduce this source check</summary>
            <p>Save the exact file from the link above. In a Hub checkout, replace the path below with your local copy.</p>
            <pre>node ports/reference.mjs ${demo} ${h(ref.path)}</pre>
            <p class="port-caption">Source SHA-256</p><code class="port-sha">${ref.sha256}</code>
            <p class="port-caption">Hub inspected the source file without running the project. The recorded check is independent of the upstream maintainers.</p>
          </details>`;
      }
      const hits = new Map(matches?.map(row => [row.id, row]));
      get('status').textContent = matches === null ? '' : matches.length ?
        hits.size + (hits.size === 1 ? ' library found' : ' libraries found') + (ref ? ' in ' + ref.label + '.' : '.') :
        'No supported references found. Showing all four libraries.';
      const selected = hits.size ? [...hits.keys()].map(id => ports.find(p => p.id === id)) : ports;
      get('rows').innerHTML = selected.map(p => {
        const hit = hits.get(p.id);
        return `<tr>
          <th scope="row"><a href="${href(p.id)}">${p.name}</a>
          ${hit ? `<small>${h(hit.path)} · line ${hit.line} · <code>${h(hit.token)}</code></small>` : ''}
          ${p.note ? `<small>${p.note}</small>` : ''}</th>
          <td>${ref ? external(ref.url + '#L' + hit.line, ref.label.split(' ')[0]) : external(p.sourceUrl, p.consumer)}</td>
          <td>${listing(p,'x86_64')}</td><td>${listing(p,'aarch64')}</td>
        </tr>`;
      }).join('');
    }
    get('batch-open').onclick = openResults;
    get('select').onclick = () => chooseFile('', async files => {
      const job = ++scan;
      demo = matches = null;
      refresh();
      get('status').textContent = 'Checking files…';
      try {
        if (files.length > PORT_LIMITS.files || files.some(f => f.size > PORT_LIMITS.fileBytes) ||
            files.reduce((n,f) => n + f.size,0) > PORT_LIMITS.totalBytes)
          throw Error('Choose up to 100 files, 1 MiB each and 4 MiB total.');
        const decoder = new TextDecoder('utf-8',{fatal:true});
        const input = await Promise.all(files.map(async file =>
          ({ path:file.name, text:decoder.decode(await file.arrayBuffer()) })));
        if (!root.isConnected || job !== scan) return;
        matches = matchPorts(input);
        refresh();
      } catch (error) {
        if (!root.isConnected || job !== scan) return;
        get('status').textContent = 'Unable to read these files. ' + error.message;
        get('clear').hidden = false;
      }
    }, true);
    function showReference(id) {
      ++scan;
      demo = id;
      const ref = references[id];
      matches = ref.matches.map(hit => ({...hit, path:ref.path.split('/').at(-1)}));
      refresh();
    }
    get('example').onclick = () => { showReference('libpng'); get('ref').focus(); };
    get('ref').onchange = event => showReference(event.target.value);
    get('clear').onclick = () => { ++scan; matches = null; demo = null; refresh(); get('select').focus(); };
    refresh();
  }

  function table(id, rows) {
    const fields = columns[id];
    return `<div class="port-table results"><table aria-label="Matching QNX guest and macOS test results">
      <thead><tr>${fields.map(([,title]) => `<th scope="col">${title}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(row => `<tr><th scope="row">${names[row.case]}</th>${fields.slice(1).map(([key]) =>
        `<td>${h(row[key])}${key.endsWith('pixels') ? ' px' : key.endsWith('bytes') ? ' B' : ''}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  async function project(id) {
    const p = ports.find(item => item.id === id);
    document.title = p.name + ' · QNX Hub';
    main.innerHTML = `<article class="port-page" id="port-${id}">
      <div class="e-trail">${crumb}<a href="#libraries">Libraries</a><span>/</span> ${p.name}</div>
      <header><h1>${p.name}</h1><p>${p.description}</p></header>
      <div class="port-layout">
        <div id="port-body" aria-busy="true"><p role="status">Checking the recorded test…</p></div>
        <aside>
          <section><h2>About</h2><p>${external(p.upstream, p.name + ' project')} · ${external(p.licenseUrl, p.license)}</p>
            <p>${p.usage}</p>
            <p>${external(p.sourceUrl, 'View source in ' + p.consumer + ' ' + p.tag)}</p>
            <p class="port-caption">Hub found ${external(references[id].url + '#L' + references[id].matches[0].line,
              references[id].matches[0].token + ' on line ' + references[id].matches[0].line)} in that release.</p></section>
          <section><h2>QNX 8.0.3 packages</h2>
            <dl>${['x86_64','aarch64'].map(arch => `<div><dt>${arch === 'aarch64' ? 'AArch64' : arch}</dt>
              <dd>${listing(p,arch)}</dd></div>`).join('')}</dl>
            <p>${external(p.recipeUrl, 'View recipe for ' + p.revision)}</p>
            ${p.note ? `<p>${p.note}</p>` : ''}
            <p class="port-caption">${p.packageName} · Dec 14, 2026 snapshot. A package listing does not establish which commit built it or how it performs on a device.</p>
          </section>
          <section class="port-upstream"><h2>Upstream test notes</h2>
            ${upstream[id].map(({label, url, note}) => `<p>${external(url,h(label))}<br>${h(note)}</p>`).join('')}
          </section>
          <section><h2>Other libraries</h2>
            <nav aria-label="Other libraries">${ports.filter(x => x.id !== id).map(x => `<a href="${href(x.id)}">${x.name}</a>`).join('')}</nav>
          </section>
        </aside>
      </div></article>`;
    const body = main.querySelector('#port-body');
    try {
      const kit = await request('ports/' + id);
      if (!body.isConnected) return;
      const host = checkReport(id, kit.digest, kit.host, 'host');
      const guest = checkReport(id, kit.digest, kit.qnx, 'qnx-x86_64');
      body.innerHTML = `<section class="port-case">
        <h2>${titles[id]}</h2>
        <p>${findings[id]}</p>
        <div class="port-facts">
          <strong>${guest.rows.length} of ${guest.rows.length} cases matched</strong>
          <span>QNX ${h(guest.release)} · x86_64 QEMU · ${h(p.name)} ${h(guest.version)}</span>
          <span>Recorded on ${archiveLabel(host)} · ${h(p.name)} ${h(host.version)}</span>
        </div>
        ${table(id,guest.rows)}
        <details class="port-details"><summary>View test output and C source</summary>
          <h3>macOS · Host</h3><pre>${h(kit.host)}</pre>
          <h3>QNX ${h(guest.release)} · x86_64 QEMU</h3><pre id="port-guest-output">${h(kit.qnx)}</pre>
          <p class="port-caption">The test reports the runtime version. The package index lists a separate snapshot.</p>
          <h3>C source</h3><pre>${h(kit.probe)}</pre></details>
        </section>
        ${id === 'zlib' ? '<section id="stream-panel"></section>' : ''}
        <section class="port-try">
          <h2>Run this test</h2>
          <p>Extract the kit to check the saved QNX result with Node.js 22.14 or later.</p>
          <pre>node ports/check.mjs ${id} --verify ports/${id}/qnx.txt --require qnx-x86_64</pre>
          <p>To run the test on your host, you’ll need a C compiler and ${id === 'libpng' ? 'pkg-config and ' : ''}the ${p.name} development files.</p>
          <pre>node ports/check.mjs ${id} &gt; result.txt</pre>
          <div class="port-actions">
            <button type="button" class="blue" id="port-kit">${I('download',16)} Download test kit</button>
            <button type="button" id="port-open">${I('fileup',16)} Check result</button>
          </div>
          <div id="port-return" role="status" aria-live="polite"></div>
          <details class="port-details"><summary>Test on QNX 8</summary>
            <p>Set up the QNX SDP on your host. Use matching development files for the target. Set <code>QNX_PORT_PREFIX</code> to their installation prefix if needed.</p>
            <label>Target <select id="port-arch"><option value="x86_64">x86_64</option><option value="aarch64">AArch64</option></select></label>
            <p id="port-arch-note" class="port-caption"></p>
            <pre id="port-build"></pre><p>Copy the binary to the target with its runtime libraries. Run it there, then bring the text file back here.</p>
            <pre>./${id}-check &gt; result.txt</pre>
            <p>Use <b>Check result</b> or verify the target explicitly in the kit.</p>
            <pre id="port-verify"></pre>
            <p class="port-caption">The kit contains original test code, with no SDK or library binaries. ZIP SHA-256</p><code class="port-sha">${kit.sha256}</code>
          </details>
          <p class="port-caption">Hub compares source identifiers and all ${host.rows.length} outcomes. Returned text is self-reported. Matching rows cannot authenticate a machine or its operator.</p>
        </section>`;
      const get = suffix => body.querySelector('#port-' + suffix);
      if (id === 'zlib') mountStreamCheck(body.querySelector('#stream-panel'));
      get('kit').onclick = () => {
        const bytes = Uint8Array.from(atob(kit.archive), ch => ch.charCodeAt(0));
        download('Hub-' + id + '-test.zip', new Blob([bytes], {type:'application/zip'}));
      };
      const target = get('arch');
      const key = id + ':' + kit.digest;
      let requestId = 0;
      const showTarget = () => {
        const version = p.packages[target.value];
        get('arch-note').textContent = version ?
          'The index lists ' + p.packageName + ' ' + version + (version === p.revision ? '.' : '. The recipe uses ' + p.revision + '.') :
          'There is no listing for ' + p.packageName + ' on this target in the snapshot. Supply your own matching build.';
        get('build').textContent = 'node ports/check.mjs ' + id + ' --build-qnx ' + target.value + ' ' + id + '-check';
        get('verify').textContent = 'node ports/check.mjs ' + id + ' --verify result.txt --require qnx-' + target.value;
      };
      target.onchange = () => { showTarget(); display(); };
      showTarget();
      function display() {
        const record = checked.get(key);
        const box = get('return');
        if (record?.system === 'QNX' && record.arch !== target.value) {
          box.className = 'port-result port-error';
          box.textContent = 'The file reports QNX ' + record.arch + '. The selected target is ' + target.value +
            '. Check the target under “Test on QNX 8”.';
          return;
        }
        box.className = !record ? '' : 'port-result ' +
          (record.error ? 'port-error' : record.target === 'host' ? 'port-host' : 'port-good');
        box.textContent = record?.error || (record ? record.rows.length + ' cases matched · ' + record.system + ' ' +
          record.release + ' · ' + record.arch + ' · ' + p.name + ' ' + record.version +
          (record.target === 'host' ? '. Host result only.' : '. QNX result supplied by the reviewer.') : '');
      }
      get('open').onclick = () => chooseFile('.txt,.log,text/plain', async ([file]) => {
        const job = ++requestId;
        checked.delete(key);
        display();
        try {
          if (file.size > reportLimit) throw Error('Choose a text result no larger than 4 KiB.');
          const result = checkReport(id, kit.digest, await file.text());
          if (!body.isConnected || job !== requestId) return;
          checked.set(key,result);
        } catch (error) {
          if (!body.isConnected || job !== requestId) return;
          checked.set(key,{error:error.message});
        }
        display();
      });
      display();
    } catch (e) {
      if (body.isConnected) body.textContent = 'Test unavailable. ' + e.message;
    } finally { body.removeAttribute('aria-busy'); }
  }

  return { directory, project, matchLinks };
}
