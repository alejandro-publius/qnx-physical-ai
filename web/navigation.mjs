import { icon } from './icons.mjs';

// Keep the same named routes for links, refresh and browser history.
const groups = [
  ['Workflows', 'builder', ['review', 'registry', 'audit', 'builder', 'codelab']],
  ['Debug', 'branch', ['build', 'compare', 'traces', 'replay']],
  ['Simulate', 'pulse', ['studio', 'playground', 'devices', 'twin']],
  ['Share', 'stack', ['forks', 'results', 'runs', 'cases', 'exchange']],
];
const descriptions = {
  forks: 'Fork a test and review its impact',
  studio: 'Test device failures in C',
  review: 'Inspect a project change',
  build: 'Compare build diagnostics',
  traces: 'Check recorded outputs',
  results: 'Verify a test campaign',
  registry: 'Choose a probe recipe',
  builder: 'Create a workflow ZIP',
  audit: 'Check a local project',
  runs: 'Review host and target results',
  codelab: 'Run your first timing check',
  compare: 'Track changes between commits',
  replay: 'Minimize a failing case',
  playground: 'Explore priority and deadlines',
  devices: 'Inject a segment fault',
  twin: 'Test two sorting policies',
  cases: 'Fork a saved regression',
  exchange: 'Share a project pack',
};
export function navigation(root, views) {
  const link = (key) =>
    `<a href="#${key}">${icon(views[key][0], 18)}<span>${views[key][1]}<small>${descriptions[key]}</small></span></a>`;
  const menu = groups
    .map(
      ([title, symbol, pages]) => `<details>
    <summary>${icon(symbol, 16)}${title}${icon('down', 13)}</summary>
    <div>${pages
      .filter((page) => Object.hasOwn(views, page))
      .map(link)
      .join('')}</div>
  </details>`,
    )
    .join('');
  root.innerHTML = `<button class="hub-toggle" type="button" aria-expanded="false">${icon('grid', 15)} <span>Tools</span> ${icon('down', 13)}</button>
    <div class="hub-menu"><a href="#home">Overview</a>${menu}</div>`;
  const toggle = root.querySelector('.hub-toggle');
  const collapse = () => {
    toggle.setAttribute('aria-expanded', 'false');
    for (const item of root.querySelectorAll('details[open]')) item.open = false;
  };
  toggle.onclick = () => {
    if (toggle.getAttribute('aria-expanded') === 'true') collapse();
    else toggle.setAttribute('aria-expanded', 'true');
  };
  root.addEventListener('click', (e) => {
    if (e.target.closest('a')) return collapse();
    const summary = e.target.closest('summary');
    if (summary)
      for (const other of root.querySelectorAll('details[open]')) {
        if (other !== summary.parentElement) other.open = false;
      }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const target = root.querySelector('details[open] summary') || toggle;
    collapse();
    (toggle.offsetWidth ? toggle : target).focus();
  });
  for (const type of ['pointerdown', 'focusin'])
    document.addEventListener(type, (e) => {
      if (!root.contains(e.target)) collapse();
    });
  return (current) => {
    collapse();
    for (const a of root.querySelectorAll('a')) {
      if (a.hash === '#' + current) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    toggle.querySelector('span').textContent = current === 'home' ? 'All tools' : views[current][1];
  };
}
