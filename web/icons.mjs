const shapes = {
  menu: 'M3 6h18M3 12h18M3 18h18',
  cube: 'M12 2 3 7v10l9 5 9-5V7L12 2zM3 7l9 5 9-5M12 12v10',
  genome: 'M5 3c0 10 14 8 14 18M19 3c0 10-14 8-14 18M6 5h12M6 19h12M8 8h8M8 16h8',
  back: 'M4 5v6h6M4 11a8 8 0 1 1 1 6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  book: 'M3 4q6-2 9 1 3-3 9-1v15q-6-2-9 1-3-3-9-1zM12 5v15',
  plus: 'M12 5v14M5 12h14',
  x: 'M5 5l14 14M5 19 19 5',
  down: 'm6 9 6 6 6-6',
  left: 'm14 6-6 6 6 6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  up: 'm6 15 6-6 6 6',
  repo: 'M5 5a2 2 0 0 1 2-2h12v17H7a2 2 0 0 1 0-4h12M5 5v13M9 7h6',
  save: 'M6 3h12v18l-6-4-6 4z',
  copy: 'M8 8h12v13H8zM15 5V3H3v12h2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  filter: 'M3 7h5m4 0h9M3 17h11m4 0h3M8 4v6M16 14v6',
  history: 'M3 10a9 9 0 1 1 1.2 7M3 4v6h6M12 7v5l4 2',
  play: 'M7 4v16l13-8z',
  check: 'm4 12 5 5 11-11',
  match: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M2 12h20',
  file: 'M5 3h9l5 5v13H5zM14 3v5h5M9 13h6M9 17h4',
  fileup: 'M4 15v5h16v-5M12 16V3M7 8l5-5 5 5',
  download: 'M4 15v5h16v-5M12 3v13M7 11l5 5 5-5',
  branch: 'M6 3v12m0 0a3 3 0 1 0 .01 0M18 9a3 3 0 1 0-.01 0M18 9q0 9-9 9',
  stack: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  mutex: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  ipc: 'M3 8h17l-5-5M21 16H4l5 5',
  pipe: 'M4 3h6v10h10v7H8a4 4 0 0 1-4-4zM2 3h10M20 11v11',
  shm: 'M3 4h18v6H3zM3 14h18v6H3zM6 7h1M6 17h1M16 7h2M16 17h2',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
  activity: 'M3 20h18M5 16V9m5 7V5m5 11v-4m5 4V3',
  builder: 'M3 3h7v6H3zM14 15h7v6h-7zM7 9v6q0 3 3 3h4m3-14v6m-3-3h6',
  terminal: 'm4 6 6 6-6 6M13 18h7',
  star: 'm12 2 3.1 6.5L22 9.6l-5 5 .95 7.1-5.95-3.4-6 3.4 1-7.1-5-5 6.9-1.1z',
  folder: 'M3 5h7l2 3h9v12H3z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.3',
  external: 'M9 5H4v15h15v-5M13 4h7v7M20 4 10 14',
};
export function icon(name, size = 18, fill = false) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="' +
    (fill ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    (shapes[name] || shapes.stack) +
    '"/></svg>'
  );
}

// The main workspace uses hash routes. The review pages keep their own controls.
const href = key => ['release', 'receiver', 'pulse', 'patch', 'trace', 'priority', 'twins'].includes(key)
  ? '/' + key + '.html' : '/#' + key;

// Use the same terms for Marketplace, keyboard search and the standalone tool headers.
export function searchQuery(value) {
  const normalize = text => text.normalize('NFKC').toLowerCase().trim()
    .replace(/[-‐‑–—]/g, ' ').replace(/\bpr\s*#?(\d+)/g, 'pr #$1')
    .replace(/\bqnx\s*(?:os\s*)?8(?:\.0(?:\.0)?)?(?![\d.])/g, 'qnx 8');
  const term = normalize(value);
  const words = term.split(/[\s@]+/).filter(Boolean);
  const matches = fields => {
    const text = normalize(fields.join(' '));
    // Don't match 14 inside a commit hash, or PR #1 inside PR #13.
    return words.every(word => /^\d+$/.test(word) ? text.split(/[^a-z0-9]+/).includes(word)
      : /^#\d+$/.test(word) ? text.split(/\s+/).includes(word) : text.includes(word));
  };
  function workflows(catalog, bootsFor = () => [], order = []) {
    if (!catalog) return [];
    // A pinned release uses only that release's reports, including in keyboard search.
    const version = words.find(word => /^v?\d+\.\d+\.\d+$/.test(word))?.replace(/^v/, '');
    const tokens = value.normalize('NFKC').toLowerCase().trim().split(/\s+/);
    const pinned = tokens.find(token => /^[a-z][a-z0-9-]*@v?\d+\.\d+\.\d+$/.test(token));
    const id = pinned?.split('@')[0] ?? tokens.find(t => t.includes('-') && Object.hasOwn(catalog.versions, t));
    const releases = version ? Object.values(catalog.versions).flat() : catalog.recipes;
    const results = [];
    for (const r of releases) {
      if ((version && r.version !== version) || (id && r.id !== id)) continue;
      const probes = r.steps.map(id => catalog.steps[id]);
      const native = probes.some(p => p.native);
      const target = native ? 'QNX 8 only' : 'Host or QNX 8';
      const boots = bootsFor(r).filter(e => e.boot && e.report.target === 'x86_64');
      if (!matches([r.id, r.name, 'version v' + r.version, r.description, r.author, r.category,
        'workflows', target, native ? 'native' : '', boots.length ? 'x86_64 QEMU' : '',
        ...probes.map(p => p.name)])) continue;
      // Prefer titles, then a single matching probe over a larger suite containing it.
      const title = normalize(r.name);
      const rank = !term ? 0 : title === term || normalize(r.id) === term ? 3
        : title.includes(term) ? 2 : probes.length === 1 && term.includes(normalize(probes[0].name)) ? 1 : 0;
      results.push({ r, native, target, boots, rank });
    }
    return results.sort((a, b) => b.rank - a.rank || order.indexOf(a.r.id) - order.indexOf(b.r.id));
  }
  return { term, normalize, matches, workflows };
}

export function mountNavigation(page, { bedside = false, searchProjects, searchWorkflows } = {}) {
  const bar = document.querySelector('[data-hub-nav]');
  if (!bar) return;
  const marketplace = ['registry', 'Marketplace', 'Find projects by author, version, or target', 'grid'];
  const changes = ['changes', 'Proposed changes', 'Review changes to a workflow or view accepted changes', 'branch'];
  const workspace = [
    ['reproduce/display', 'Project map', 'Compare before and after in a floating map linked to VS Code', 'stack'],
    ['packages', 'QNX packages', 'Search QNX ports by package, version and CPU', 'repo'],
    ['builder', 'Workflow builder', 'Edit a versioned workflow', 'builder'],
    ['runs', 'Workflow runs', 'Compare reports from your run history', 'history'],
  ];
  const labs = [
    ['Code and releases', [
      ['address', 'Public source review', 'Compare 408 inputs for the PCA9685 parser', 'repo'],
      ['patch', 'Wrapper test', 'Trace a fix across seven programs', 'branch'],
      ['release', 'Release replay', 'Compare recorded system behavior', 'history'],
    ]],
    ['Real-time messaging', [
      ['trace', 'QNX pulse trace', 'Follow a delayed alert through the kernel', 'pulse'],
      ['priority', 'Pulse priorities', 'Compare delivery policies', 'stack'],
      ['pulse', 'Pulse review', 'Replay a delayed alert in 3D and C', 'clock'],
      ['receiver', 'Receiver tests', 'Test 7 faults with 5 messages', 'activity'],
    ]],
    ['Simulations', [
      ['genome', 'Genome Lab', 'Inspect synthetic packet delivery', 'genome'],
      ['twins', 'Digital twins', 'View simulated lab instruments', 'cube'],
      ...(bedside ? [['bedside', 'Bedside handoff', 'Inspect a change of signal source', 'activity']] : []),
    ]],
  ];
  const guide = ['codelab', 'Codelab', 'Run your first workflow', 'book'];
  const destinations = [
    ['home', 'Home', 'QNX Hub', 'stack'], marketplace, changes, ...workspace, guide,
    ...labs.flatMap(([, links]) => links),
  ];
  const direct = ([key, title], label = title) =>
    `<a class="hub-guide" data-page="${key}" href="${href(key)}">${label}</a>`;
  const entry = ([key, label, , glyph]) =>
    `<a class="hub-entry" data-page="${key}" href="${href(key)}">${icon(glyph)}${label}</a>`;
  const group = (id, label, content) => `<div class="hub-group">
    <button type="button" class="hub-toggle" aria-expanded="false" aria-controls="${id}">${label}${icon('down', 14)}</button>
    <div class="hub-menu" id="${id}" hidden>${content}</div>
  </div>`;
  const keyName = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl ';
  bar.insertAdjacentHTML('afterbegin', `<div class="mast-inner">
    <a class="hub-mark" data-page="home" href="/#home" aria-label="QNX Hub home"><img src="/icon.svg" alt="" width="30" height="30">QNX<span>Hub</span></a>
    <div class="hub-links" id="hub-links" role="navigation" aria-label="Main">
      ${direct(marketplace)}${direct(changes, 'Changes')}
      ${group('hub-workspace', 'Workspace', workspace.map(entry).join(''))}
      ${group('hub-labs', 'Labs', labs.map(([label, links]) =>
        `<div role="group" aria-label="${label}"><div class="hub-label">${label}</div>${links.map(entry).join('')}</div>`
      ).join(''))}
      ${direct(guide)}
    </div>
    <button type="button" class="hub-find" aria-label="Search QNX Hub" aria-haspopup="dialog"
      aria-keyshortcuts="Control+k Meta+k" title="Search QNX Hub (${keyName}K)">
      ${icon('search', 17)}<span>Search QNX Hub</span><kbd>${keyName}K</kbd>
    </button>
    <button type="button" aria-controls="hub-links" aria-expanded="false" class="hub-burger" aria-label="Toggle navigation">${icon('menu', 21)}</button>
  </div>`);

  const tools = bar.querySelector('.mast-tools');
  const burger = bar.querySelector('.hub-burger');
  const commands = [];
  if (page === 'workspace') {
    bar.querySelector('#hub-workspace').append(tools);
    for (const action of tools.querySelectorAll('[data-act]')) {
      const { act, icon: glyph } = action.dataset;
      commands.push([act, action.textContent.trim(), 'Workspace', glyph]);
      action.insertAdjacentHTML('afterbegin', icon(glyph));
    }
  } else burger.before(tools);

  const close = bindDisclosures(bar, burger);
  const search = mountSearch(bar, destinations, commands, searchProjects, searchWorkflows, close);
  return current => {
    close();
    search.close();
    document.body.dataset.screen = current;
    for (const link of bar.querySelectorAll('[data-page]')) {
      if (current === link.dataset.page) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    for (const group of bar.querySelectorAll('.hub-group')) {
      group.querySelector('button').classList.toggle('is-current', !!group.querySelector('[aria-current]'));
    }
  };
}

function bindDisclosures(bar, burger) {
  const area = bar.querySelector('.hub-links');
  const toggles = [...area.querySelectorAll('.hub-toggle')];
  const expand = (item, open) => {
    item.setAttribute('aria-expanded', String(open));
    if (item === burger) bar.classList.toggle('show-nav', open);
    else item.nextElementSibling.hidden = !open;
  };
  const close = () => [burger, ...toggles].forEach(item => expand(item, false));
  const mobileOpen = () => bar.classList.contains('show-nav');
  burger.onclick = () => {
    if (mobileOpen()) return close();
    expand(burger, true);
    area.scrollTop = 0;
    area.querySelector('a').focus({ preventScroll: true });
  };
  for (const toggle of toggles) {
    const group = toggle.parentElement;
    const panel = toggle.nextElementSibling;
    toggle.onclick = () => {
      const open = panel.hidden;
      toggles.forEach(other => expand(other, open && other === toggle));
    };
    group.addEventListener('focusout', event => {
      if (event.relatedTarget && !group.contains(event.relatedTarget)) expand(toggle, false);
    });
    group.addEventListener('keydown', event => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      if (panel.hidden) toggle.click();
      event.preventDefault();
      const items = [...panel.querySelectorAll('a,button')];
      const index = items.indexOf(event.target);
      const last = items.length - 1;
      if (event.key === 'Home') items[0].focus();
      else if (event.key === 'End') items[last].focus();
      else if (event.key === 'ArrowUp') items[index <= 0 ? last : index - 1].focus();
      else items[index === last ? 0 : index + 1].focus();
    });
  }
  bar.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const active = toggles.find(item => !item.nextElementSibling.hidden);
    if (active) {
      expand(active, false);
      active.focus();
    } else if (mobileOpen()) {
      close();
      burger.focus();
    }
  });
  area.addEventListener('focusout', event => {
    const next = event.relatedTarget;
    if (next && next !== burger && !area.contains(next)) close();
  });
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return close();
    if (bar.contains(event.target) && event.target.closest('.hub-toggle,.hub-burger')) return;
    const action = event.target.closest('.hub-menu [data-act]');
    const link = event.target.closest('a');
    if (!action && !link && event.target.closest('.hub-menu')) return;
    if (action) {
      // A modal must return focus to a control that remains visible.
      const opener = mobileOpen() ? burger : action.closest('.hub-group').querySelector('.hub-toggle');
      opener.focus({ preventScroll: true });
    }
    close();
    if (link?.href === location.href && link.hash && !event.defaultPrevented &&
        !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      document.querySelector('main')?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  });
  window.matchMedia?.('(max-width: 1000px)').addEventListener('change', close);
  return close;
}

function mountSearch(bar, destinations, commands, searchProjects, searchWorkflows, close) {
  const token = document.querySelector('meta[name=hub-session]')?.content;
  const label = !token ? 'Find a tool' : searchProjects
    ? 'Find a project, tool, or workflow' : 'Find a tool or workflow';
  const search = document.createElement('dialog');
  search.className = 'hub-search';
  search.setAttribute('aria-label', 'Search QNX Hub');
  search.innerHTML = `<div class="hub-query">${icon('search', 20)}
    <input type="search" placeholder="Search or jump to…" aria-label="${label}" aria-controls="hub-results" autocomplete="off" autofocus>
    <button type="button" aria-label="Close search">${icon('x')}</button></div>
    <div class="hub-options" id="hub-results"></div>
    <div class="hub-selection" role="status"></div>
    <div class="hub-keys"><span>↑ ↓ Navigate</span><span>↵ Open</span><span>Esc Close</span></div>`;
  document.body.append(search);
  const trigger = bar.querySelector('.hub-find');
  const input = search.querySelector('input');
  const list = search.querySelector('.hub-options');
  const status = search.querySelector('.hub-selection');
  let index = 0, matches = [], catalog;
  const addResult = (url, name, detail, glyph, act) => {
    const item = document.createElement(act ? 'button' : 'a');
    if (act) item.dataset.act = act;
    else item.href = url;
    item.className = 'hub-entry';
    item.innerHTML = icon(glyph) + '<span><b></b><small></small></span>' + icon('arrow', 14);
    item.querySelector('b').textContent = name;
    item.querySelector('small').textContent = detail;
    list.append(item);
    matches.push(item);
  };
  const highlight = next => {
    matches[index]?.classList.remove('highlight');
    index = next;
    const item = matches[index];
    item?.classList.add('highlight');
    status.textContent = item
      ? `${item.querySelector('b').textContent}, ${index + 1} of ${matches.length}` : 'No results found';
  };
  const draw = (keepPosition = false) => {
    // The first catalog response appends workflows after the current results.
    const restoreFocus = keepPosition && list.contains(document.activeElement);
    const scroll = keepPosition ? list.scrollTop : 0;
    const query = searchQuery(input.value);
    const filter = rows => rows.filter(row => query.matches(row.slice(0, 3)));
    const tools = filter(destinations);
    const workflows = searchWorkflows ? searchWorkflows(query) : query.workflows(catalog);
    matches = [];
    list.replaceChildren();
    const addTool = ([key, name, detail, glyph]) => addResult(href(key), name, detail, glyph);
    const exact = tools.filter(([, name]) => query.normalize(name) === query.term);
    exact.forEach(addTool);
    const addWorkflow = ({ r, target, boots }) => addResult(
      '/#workflow/' + encodeURIComponent(r.id) + '/' + encodeURIComponent(r.version),
      r.name, 'Workflow · v' + r.version + ' · ' + target + (boots.length ? ' · QEMU' : ''), 'terminal');
    // Use the live workspace catalog so newly imported workflows and proof stay in sync.
    if (query.term && searchWorkflows) workflows.forEach(addWorkflow);
    const routes = new Set(exact.map(([key]) => href(key)));
    if (query.term && searchProjects) {
      for (const project of searchProjects(query.term)) {
        const url = project.url.startsWith('#') ? '/' + project.url : project.url;
        if (!routes.has(url)) addResult(url, project.name, project.label, 'repo');
        routes.add(url);
      }
    }
    tools.filter(([key]) => !routes.has(href(key))).forEach(addTool);
    if (query.term) {
      for (const [act, name, detail, glyph] of filter(commands)) addResult(null, name, detail, glyph, act);
    }
    if (!query.term || !searchWorkflows) workflows.forEach(addWorkflow);
    if (!matches.length) list.innerHTML = '<p>No results found. Try a different search.</p>';
    list.scrollTop = scroll;
    highlight(keepPosition ? index : 0);
    if (restoreFocus) matches[index]?.focus({ preventScroll: true });
  };
  input.oninput = () => draw();
  list.addEventListener('focusin', event => {
    const next = matches.indexOf(event.target);
    if (next !== -1) highlight(next);
  });
  search.querySelector('button').onclick = () => search.close();
  search.onclick = event => {
    if (event.target === search || event.target.closest('.hub-entry')) search.close();
  };
  search.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      search.close();
    }
    if (!matches.length) return;
    if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      matches[index].click();
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      input.focus();
      highlight((index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
      matches[index].scrollIntoView({ block: 'nearest' });
    }
  };
  const open = async () => {
    if (bar.querySelector('.hub-menu:focus-within') || bar.classList.contains('show-nav')) {
      trigger.focus({ preventScroll: true });
    }
    close();
    input.value = '';
    draw();
    search.showModal();
    input.focus();
    if (!token || searchWorkflows || catalog) return;
    try {
      const response = await fetch('/api/catalog', { headers: { 'x-qnx-hub': token } });
      if (!response.ok) return;
      catalog = await response.json();
      if (search.open) draw(true);
    } catch { /* Tool links remain available if the catalog cannot be read. */ }
  };
  trigger.onclick = open;
  document.addEventListener('keydown', event => {
    if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !document.querySelector('dialog[open]')) {
      event.preventDefault();
      open();
    }
  });
  return search;
}
const standalone = globalThis.document?.querySelector('[data-hub-nav]')?.dataset.hubNav;
if (standalone && standalone !== 'workspace' && document.documentElement.dataset.portable !== 'true') {
  const update = mountNavigation(standalone);
  update(standalone);
}
