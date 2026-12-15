// The standalone build supplies the same verified review object as the CLI.
(() => {
  const get = id => document.getElementById(id);
  const el = (tag, text = '', className = '') => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
  };
  const names = items => new Intl.ListFormat('en').format(items);
  const pair = get('pair');
  const matrix = get('samples');
  const kitStatus = get('kitStatus');
  const returnedKit = get('returnedKit');
  const verifyStatus = get('verifyStatus');
  const stats = review.stats;
  let comparison;
  let verification = 0;
  const exit = (row, key) => row[key + 'Raw'].split(' ').at(-1);

  // Put the rising total and the equal-score exercise first, without giving away the outcomes.
  const first = {before:35, after:61};
  const options = [first, ...review.ties, {before:33, after:35}, {before:35, after:45},
    {before:37, after:39}, {before:39, after:63}];
  function addPair({before, after}) {
    const key = [before, after].join('-');
    if (![...pair.options].some(o => o.value === key)) {
      pair.add(new Option('Set ' + before + ' → Set ' + after, key));
    }
    return key;
  }
  options.forEach(addPair);
  // A recipient opening a fresh copy must be able to select every follow-up kit.
  for (const {before, after} of options) {
    const {best} = review.compare(before, after);
    if (after !== best) addPair({before:after, after:best});
    if (best !== 63) addPair({before:best, after:63});
  }
  get('path').textContent = review.path;
  get('digest').textContent = review.sha256;
  get('target').textContent = review.target;

  function renderMatrix(done) {
    const c = comparison;
    const showFix = done && c.best !== c.after;
    get('hint').textContent = done ? 'Failed close' : 'Select any regressions';
    get('best').hidden = !showFix;
    const keys = showFix ? ['before', 'after', 'best'] : ['before', 'after'];
    for (const key of keys) {
      const count = c[key + 'Pass'] + '/' + c.rows.length + ' pass';
      get(key).replaceChildren((key === 'best' ? 'Fix ' : 'Set ') + c[key], el('span', count));
    }
    matrix.replaceChildren();
    for (const row of c.rows) {
      const tr = el('tr');
      const title = el('th');
      title.scope = 'row';
      if (done) {
        title.append(row.name);
        if (row.before !== row.after) {
          tr.className = row.before ? 'lost' : 'gained';
          title.append(el('span', row.before ? 'Lost' : 'Gained'));
        }
      } else {
        const label = el('label');
        const input = el('input');
        input.type = 'checkbox';
        input.name = 'regression';
        input.value = row.name;
        label.append(input, row.name);
        title.append(label);
      }
      tr.append(title);
      for (const key of keys) {
        const cell = el('td');
        cell.append(el('code', 'exit ' + exit(row, key)));
        tr.append(cell);
      }
      matrix.append(tr);
    }
    renderEvidence(keys, done);
  }

  function renderEvidence(keys, done) {
    const c = comparison;
    const lines = get('lines');
    lines.replaceChildren();
    for (const row of c.rows) {
      lines.append(el('strong', row.name));
      for (const key of keys) {
        for (const field of [key + 'Clean', key]) {
          const n = row[field + 'Line'];
          const line = el('code');
          line.id = 'L' + n;
          line.tabIndex = -1;
          line.append(el('span', 'L' + n), row[field + 'Raw']);
          lines.append(line);
        }
      }
    }
    const cmd = 'node tools/review-challenge/replay.mjs ';
    const commands = [cmd + c.before + ' ' + c.after];
    if (keys.includes('best')) commands.push(cmd + c.after + ' ' + c.best);
    commands.push(cmd + '--audit');
    get('commands').textContent = commands.join('\n');
    get('audit').textContent = done
      ? 'Of ' + stats.pairs + ' pairs with both library edits, ' + stats.ties +
        ' tied. In ' + stats.trades + ' of those ties, different programs passed. ' +
        'All seven follow-up reads worked in ' + stats.recovered + ' of ' + stats.sets +
        ' sets, yet ' + stats.falseAccepts + ' of those sets hid at least one failure. ' +
        'The results matched ' + stats.repeats + ' additional QNX boots with 88 observations each.'
      : '';
  }

  function cite(row, key) {
    const id = 'L' + row[key + 'Line'];
    const link = el('a', 'exit ' + exit(row, key) + ' · ' + id);
    link.href = '#' + id;
    link.addEventListener('click', event => {
      event.preventDefault();
      get('log').open = true;
      get(id).focus();
    });
    return link;
  }

  function kitSummary(c) {
    const blocked = c.bestPass < c.rows.length;
    return el('strong', 'Set ' + c.best + ' patch ' + (blocked ? 'blocked' : 'passes') +
      ' · ' + c.bestPass + '/' + c.rows.length + ' programs', blocked ? 'blocked' : 'passed');
  }

  function feedback(selected) {
    const c = comparison;
    const lost = c.lost.length;
    const count = lost === 1 ? 'one regression' : lost + ' regressions';
    get('title').textContent = 'Set ' + c.after + (lost ? ' has ' + count : ' keeps every prior pass');
    get('lead').textContent = lost
      ? 'An exit of 0 hides the failed close from a supervisor, even when the next read works.'
      : 'Every program that reported the failed close in set ' + c.before + ' still reports it.';
    const failures = c.rows.length - c.afterPass;
    get('verdict').textContent = lost ? 'Request changes' : failures
      ? 'No regressions · ' + failures + (failures === 1 ? ' failure remains' : ' failures remain')
      : 'All seven programs pass';
    const matched = selected.length === lost && c.lost.every(name => selected.includes(name));
    const choice = selected.length ? 'You flagged ' + names(selected) + '.'
      : 'You flagged no programs.';
    get('choice').textContent = matched ? 'Your review matches the guest log.' : choice;
    const changes = get('changes');
    changes.replaceChildren();
    for (const name of [...c.lost, ...c.gained]) {
      const row = c.rows.find(r => r.name === name);
      const msg = el('p');
      msg.append(el('strong', name), row.before ? ' stopped reporting the failure.' : ' now reports the failure.',
        el('br'), cite(row, 'before'), ' → ', cite(row, 'after'));
      changes.append(msg);
    }
    const reason = get('reason');
    get('expectedKit').textContent = 'Sets ' + c.before + ' → ' + c.after + ' · Base 4d3db29';
    kitStatus.replaceChildren(kitSummary(c), el('br'), 'Review kit for ' + c.before + ' → ' + c.after);
    if (lost) {
      get('repair').textContent = 'Smallest repair · Set ' + c.best + ' · ' + c.bestPass + '/7';
      reason.replaceChildren('Keep set ' + c.after + ' and add the ' + names(c.added) +
        (c.added.length === 1 ? ' caller edit.' : ' caller edits.'));
      for (const name of [...c.lost, ...c.gained]) {
        const row = c.rows.find(r => r.name === name);
        reason.append(el('br'), name + (row.before ? ' restored · ' : ' retained · '), cite(row, 'best'));
      }
      get('next').textContent = 'Review set ' + c.best;
    } else {
      get('repair').textContent = c.afterPass + '/' + c.rows.length + ' programs pass';
      const remaining = c.rows.filter(r => !r.after).map(r => r.name);
      reason.textContent = remaining.length ? names(remaining) +
        (remaining.length === 1 ? ' still hides the failure.' : ' still hide the failure.')
        : 'All programs report the failed close. All follow-up reads returned byte 73.';
      get('next').textContent = remaining.length ? 'Review set 63' : 'Try another pair';
    }
  }

  const selectedPrograms = () => [...matrix.querySelectorAll(':checked')].map(input => input.value);
  function showDecision() {
    const n = selectedPrograms().length;
    get('submit').textContent = 'Check my review' + (n ? ' (' + n + ' flagged)' : '');
  }

  function start(before, after) {
    comparison = review.compare(before, after);
    const {beforePass, afterPass, rows} = comparison;
    pair.value = addPair(comparison);
    // A recipient must reopen the same comparison, even when two kits include the same patch.
    const hash = '#' + pair.value;
    if (location.hash !== hash) {
      try { history.replaceState(history.state, '', hash); }
      catch { location.replace(hash); }
    }
    get('title').textContent = 'Did set ' + after + ' keep every prior pass?';
    const score = beforePass === afterPass
      ? 'Both sets pass ' + beforePass + '/' + rows.length + ' programs.'
      : 'Passing programs change from ' + beforePass + '/' + rows.length + ' to ' + afterPass + '/' + rows.length + '.';
    get('lead').textContent = score + ' Compare the exit codes after the I²C service stopped.';
    get('instructions').hidden = false;
    get('findings').hidden = true;
    kitStatus.replaceChildren();
    kitStatus.classList.remove('error');
    verification++;
    get('verify').open = false;
    returnedKit.value = '';
    get('expectedKit').replaceChildren();
    verifyStatus.replaceChildren();
    verifyStatus.classList.remove('error');
    get('changes').replaceChildren();
    get('reason').replaceChildren();
    get('log').open = get('replay').open = false;
    renderMatrix(false);
    showDecision();
  }

  matrix.addEventListener('change', showDecision);
  pair.addEventListener('change', () => start(...pair.value.split('-').map(Number)));
  get('back').addEventListener('click', event => {
    event.preventDefault();
    get('title').focus();
  });
  get('review').addEventListener('submit', event => {
    event.preventDefault();
    if (get('instructions').hidden) return;
    feedback(selectedPrograms());
    get('instructions').hidden = true;
    get('findings').hidden = false;
    renderMatrix(true);
    get('title').focus();
  });
  get('next').addEventListener('click', () => {
    const {after, best} = comparison;
    if (best !== after) start(after, best);
    else if (best !== 63) start(best, 63);
    else {
      const next = review.ties.find(p => p.before === after) || review.ties[0];
      start(next.before, next.after);
    }
    get('title').focus();
  });
  get('download').addEventListener('click', () => {
    if (get('findings').hidden) return;
    const link = el('a');
    let url;
    try {
      const {blob, name} = downloadKit(comparison);
      url = URL.createObjectURL(blob);
      link.href = url;
      link.download = name;
      link.hidden = true;
      document.body.append(link);
      link.click();
      kitStatus.classList.remove('error');
      kitStatus.replaceChildren(kitSummary(comparison), el('br'), name, el('br'),
        'After verification, extract and run ', el('code', 'node recheck.mjs'));
    } catch {
      kitStatus.classList.add('error');
      kitStatus.textContent = 'Could not download the review kit. Try again or use Recheck from source.';
    } finally {
      link.remove();
      if (url) setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  });
  // Treat the selected file as opaque bytes. Only this page chooses the pair,
  // base revision, patch and evidence. Never inspect the returned ZIP's entries.
  async function matchesKit(file, c) {
    const {blob} = downloadKit(c);
    if (file.size !== blob.size) return false;
    const [expected, actual] = await Promise.all([blob.arrayBuffer(), file.arrayBuffer()]);
    const trusted = new Uint8Array(expected);
    const bytes = new Uint8Array(actual);
    return expected.byteLength === blob.size && bytes.length === blob.size &&
      bytes.every((value, i) => value === trusted[i]);
  }
  returnedKit.addEventListener('change', async () => {
    const request = ++verification;
    const c = comparison;
    const file = returnedKit.files[0];
    verifyStatus.classList.remove('error');
    verifyStatus.replaceChildren();
    if (!file || get('findings').hidden) return;
    verifyStatus.textContent = 'Comparing ZIP files…';
    let match;
    try {
      match = await matchesKit(file, c);
    } catch {
      match = null;
    }
    // A slow read must never restore an earlier result after a file or pair switch.
    if (request !== verification) return;
    if (!match) {
      verifyStatus.classList.add('error');
      verifyStatus.textContent = match === null
        ? 'Could not check the ZIP. Choose a readable file or verify from source.'
        : 'ZIP mismatch. Keep it closed. Check the set order and Hub release.';
      return;
    }
    const missing = c.rows.filter(row => !row.best);
    verifyStatus.replaceChildren('Exact ZIP match for ' + c.before + ' → ' + c.after + '.', el('br'), kitSummary(c));
    for (const row of missing) {
      verifyStatus.append(el('br'), row.name + ' · ', cite(row, 'best'));
    }
  });
  // Deep links may select an offered comparison, never supply a verdict.
  function openPair() {
    const requested = location.hash.slice(1);
    if (comparison && pair.value === requested) return;
    const option = [...pair.options].find(item => item.value === requested);
    if (option) start(...option.value.split('-').map(Number));
    else start(first.before, first.after);
  }
  window.addEventListener('hashchange', openPair);
  openPair();
  get('challenge').hidden = false;
})();
