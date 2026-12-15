import {industries, problems, industryIntent, industryReports} from './directory.mjs';
import {icon} from './icons.mjs';
import {sourceChecks} from './source-checks.mjs';
import {subjects, technologies} from './qnx-resources.mjs';

// One simple outline for each industry. The text remains the accessible name.
const art = {
  automotive: 'M4 22l4-9 7-2h12l7 3 3 8v9h-5v-3H9v3H4z M8 20h26M8 24h5m14 0h5M3 18h3m29 0h3',
  'commercial-vehicles': 'M4 26V11h21v15H14m11-10h7l5 6v5h-3m-7 0H14 M7 27a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0 M27 27a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0 M29 17v5h7M9 16h11',
  defense:'M8 9l12-4 12 4v10c0 7-6 13-12 16-6-3-12-9-12-16z M14 17l6-3 6 3-6 3zM14 22l6 3 6-3',
  'heavy-machinery': 'M3 28h23v-5h-5l-3-9h-8v9H3z M10 23h11M15 14V9h6l10 7 3 8M20 18l8 1 2 7-3 4h10l-3-6M7 28a3 3 0 0 0 0 6h15a3 3 0 0 0 0-6',
  'industrial-automation':'M5 33h30V9h-5l-1 9-3 1v-6l-10 6v-6L5 20zM10 25h3v3h-3zM18 25h3v3h-3zM26 25h3v3h-3z',
  'medical-devices':'M4 9h32v19H4zM9 19h5l3-6 5 11 3-6h6M20 29v4m-7 0h14',
  'rail-systems':'M10 25V10q0-5 10-5t10 5v15q0 4-4 4H14q-4 0-4-4z M10 11h20M10 20h20M15 24h1m8 0h1M15 29l-5 6m15-6 5 6M13 33h14',
  robotics:'M5 34h23m-19 0 3-5h10l3 5M13 29l-4-11m11 11-5-13m-5-1a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M14 11l11-5 4 6-12 5m11-5 3 6M27 21l4-3 5 2m-9 1v5m9-6 1 5',
};
function mark(id) {
  return `<svg aria-hidden="true" viewBox="0 0 40 40" width="38" height="38" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85"><path d="${art[id]}"/></svg>`;
}
export function explore() {
  return `<section class="fields" aria-labelledby="industry-title">
    <div class="field-heading"><h2 id="industry-title">Browse by industry</h2>
      <div class="field-actions"><a href="#topics">Technologies and tutorials ${icon('arrow',16)}</a>
      <a href="#registry?type=Issues">Issues and pull requests ${icon('arrow',16)}</a></div></div>
    <nav aria-label="Industries">${industries.map(field=>`<a href="${field.url}">
      ${mark(field.id)}<span><strong>${field.name}</strong><small>${field.subtitle}</small></span></a>`).join('')}</nav>
  </section>`;
}

export function filters(field, problem, type, topic, report) {
  const select = (id,label,all,values,active) =>
    `<label>${label}<select id="${id}"><option value="">${all}</option>${values.map(v=>
      `<option value="${v.id}" ${active===v?'selected':''}>${v.name}</option>`).join('')}</select></label>`;
  return `<div class="field-filters">${select('industry','Industry','All industries',industries,field)}
    ${select('problem','Problem','All problems',problems,problem)}
    ${type==='Guides'?select('topic','Tutorial topic','All topics',subjects,topic):''}
    ${type==='Issues'?select('report','Show','All reports',reportTypes,report):''}</div>`;
}

const isOpenIssue = x=>x.state==='open' && x.source.includes('/issues/');
export const reportTypes = [
  {id:'open',name:'Open issues',match:isOpenIssue},
  {id:'closed',name:'Closed issues',match:x=>x.state==='closed' && x.source.includes('/issues/')},
  {id:'pull',name:'Pull requests',match:x=>x.state && x.source.includes('/pull/')},
];
const topicPath = topic => '#registry?type=Guides&topic='+topic.id;

export function topicsPage() {
  return `<article class="resource-index">
    <div class="e-trail"><a href="#registry">Marketplace</a> / Resources</div>
    <h1>Technologies and tutorials</h1>
    <p>Pick a topic to find a QNX codelab. Guides list the author, difficulty and any platform specified by QNX.</p>
    <nav aria-label="Tutorial topics">${subjects.map(topic=>`<a href="${topicPath(topic)}">
      <strong>${topic.name}</strong><span>${topic.count} ${topic.count===1?'guide':'guides'} ${icon('arrow',15)}</span></a>`).join('')}</nav>
    <h2>QNX technologies</h2>
    <p>These links open QNX’s own site. Product information and certification details come from QNX.</p>
    <div class="qnx-tech">${technologies.map(group=>`<section><h3>${group.name}</h3>
      ${group.links.map(link=>`<a href="${link.url}" target="_blank" rel="noopener noreferrer">${link.title} ${icon('external',13)}</a>`).join('')}</section>`).join('')}</div>
    <div class="field-actions"><a href="#home">Browse by industry ${icon('arrow',15)}</a><a href="#registry?type=Guides">All guides ${icon('arrow',15)}</a></div>
  </article>`;
}

export function spotlight(field, index) {
  if (!field) return '';
  const item = index.find(x=>x.id===field.start[0]);
  const reports = index.filter(x=>x.state && x.fields.includes(field));
  const open = reports.filter(isOpenIssue).length;
  return `<section class="field-focus" aria-label="Suggested starting point">
    ${mark(field.id)}<div><p>${field.question}</p>
    <a href="${item.url}">${item.name} ${icon('arrow',14)}</a>
    ${field.id==='automotive'?'<a class="pm-field" href="#reproduce/local?project=cockpit">Map the cockpit files →</a><a class="pm-field" href="#mutations">Catch a stale alert →</a>':
      field.id==='medical-devices'?'<a class="pm-field" href="#reproduce/phila">Unplug a simulated probe →</a>':
      ['industrial-automation','heavy-machinery'].includes(field.id)?'<a class="pm-field" href="#reproduce/display">Open project map →</a>':''}</div>
    <div class="field-source"><a href="${field.url}?type=Issues">${reports.length} related report${reports.length===1?'':'s'} ${icon('arrow',13)}</a>
      ${open?`<a href="${field.url}?type=Issues&report=open">${open} open issue${open===1?'':'s'} ${icon('arrow',13)}</a>`:''}
      <a href="${field.source}" target="_blank" rel="noopener noreferrer">QNX overview ${icon('external',13)}</a></div>
  </section>`;
}
export function reportNote(field,items) {
  const [id,question]=industryReports[field?.id] || [];
  const report=id && items.find(x=>x.id===id);
  const source=field ? 'These are examples from QNX sample and port repositories. The industry connections are Hub’s.' :
    'Sources are QNX sample and port repositories.';
  return `<div class="directory-note">${report?`<strong>${question}</strong>
    <a href="${report.url}">${report.name} ${icon('arrow',14)}</a>`:''}
    ${source} Status was checked on December 15, 2026.</div>`;
}

export function reference(entry, index, escape, recipes=[]) {
  const item = index.find(x=>x.id===entry.related);
  const issue = entry.type==='Issues';
  const tutorial = Boolean(entry.topics);
  const handle = entry.source.startsWith('https://github.com/') ? entry.source.split('/').slice(3,5).join('/') : '';
  const by = entry.author ? ' · ' + (entry.state ? 'Opened by ' : 'By ') + escape(entry.author) : '';
  const direct = ['Direct comparison','Tested change'].includes(entry.relationship);
  const context = direct ? entry.id==='rig' ? 'Hub tested the LCD, light and temperature programs from revision 31485c4 on a QNX 8 virtual machine with a simulated bus.' :
    entry.id==='checksum' ? 'Hub tests the sensor checksum change against a QNX 8 recording and a simulated sensor.' :
    'Hub tested the proposed I²C change in a QNX 8 x86-64 virtual machine with a simulated bus. Physical board behavior is unknown.' :
    'This exercise illustrates a related engineering problem. It does not test the linked project.';
  const link = tutorial ? 'Open QNX codelab' : entry.source.includes('/pull/') ? 'Read pull request' : issue ? 'Read issue' :
    entry.source.startsWith('https://github.com/') ? 'View pinned source' : 'Open reference';
  return `<article class="source-page">
    <div class="e-trail"><a href="#registry">Marketplace</a> / <a href="#registry?type=${entry.type}">${entry.type}</a></div>
    ${entry.preview?`<div class="directory-note">In this tab only. This listing came from a local file or draft. Reload to clear it.</div>`:''}
    <h1>${escape(entry.name)}</h1><div class="source-byline">${escape(entry.label)}${by}</div>
    ${handle?`<div class="source-owner">${escape(handle)}${entry.revision?' · '+escape(entry.revision.slice(0,10)):''}</div>`:''}
    <p>${escape(entry.description)}</p>
    <a class="source-action" href="${escape(entry.source)}" target="_blank" rel="noopener noreferrer">${link} ${icon('external',16)}</a>
    ${entry.revision && handle?`<a class="pm-open-source" href="#reproduce/local?project=${escape(entry.id)}">${icon('stack',16)} Map this project</a>`:''}
    ${entry.revision?'<p class="source-license">Check the licence at this revision before reusing code.</p>':''}
    ${sourceChecks(entry,escape,recipes)}
    ${item ? `<section><h2>${direct?'Check the recorded result':'Try a related test'}</h2>
      <p>${context}</p>
      <a class="related-test" href="${item.url}"><span><strong>${escape(item.name)}</strong>
        <small>${escape(item.label)}</small></span>${icon('arrow',18)}</a>
    </section>` : ''}
    ${tutorial ? `<nav aria-label="Tutorial topics"><h2>More QNX codelabs</h2>
      ${subjects.filter(t=>entry.topics.includes(t.name)).map(t=>`<a href="${topicPath(t)}">${t.name} ${icon('arrow',14)}</a>`).join('')}
      <a href="#topics">Browse all topics ${icon('arrow',14)}</a></nav>` : ''}
    ${entry.fields.length?`<nav aria-label="Browse related industries"><h2>Related industries</h2>
      ${entry.fields.map(f=>`<a href="${f.url}">${f.name} ${icon('arrow',14)}</a>`).join('')}</nav>`:''}
    ${!issue && entry.issues.length?`<nav aria-label="Browse problems"><h2>Issues and pull requests by problem</h2>
      ${entry.issues.map(p=>`<a href="#registry?type=Issues&problem=${p.id}">${p.name} ${icon('arrow',14)}</a>`).join('')}</nav>`:''}
  </article>`;
}

export function directorySuggestions(query,within) {
  if (!query.term) return [];
  const intent=industryIntent(query.term,within);
  const fields=[];
  if(intent){
    const {field,type,report}=intent;
    const filter=reportTypes.find(t=>t.id===report);
    const kind=filter?.name || type;
    const url=(field?.url || '#registry')+(type?'?type='+type:'')+(report?'&report='+report:'');
    fields.push({name:field ? field.name+(kind?' · '+kind:'') : kind,url,
      label:field ? 'Browse industry · '+field.subtitle : 'QNX samples and ports'});
  }
  const terms = ['technology','technologies','tutorial','tutorials','codelabs','guides'];
  return [
    ...fields,
    ...(terms.includes(query.term) || technologies.some(g=>[g.name,...g.links.map(l=>l.title)].some(x=>query.normalize(x)===query.term)) ?
      [{name:'Technologies and tutorials',url:'#topics',label:'Browse QNX resources'}] : []),
  ];
}
