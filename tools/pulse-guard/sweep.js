// The CLI and the browser read the same data. Only the first trial logs every
// success. Subsequent trials print every failure and a checksum of all rows.
(() => {
  const rules = ['8', '9', 'lease'];
  const last = 1026, repeats = 100;
  function need(ok, why) { if (!ok) throw Error(why); }

  function expected(gap) {
    // Derive reuse from distance. The C guard instead masks the wire values.
    const slot = gap % 2;
    return [gap, slot, 1 + Math.floor(gap / 2), 1 - slot,
      +(gap % 512 === 0), 1, +(gap % 1024 === 0), 1, 0, 1];
  }
  function row(raw, gap, custom = false) {
    const fields = raw.split(' ');
    need(fields.length === (custom ? 12 : 10) &&
      fields.slice(0, 10).join(' ') === expected(gap).join(' '), 'Unexpected decisions at R' + (41 + gap));
    if (custom) need(/^[01] [01]$/.test(fields.slice(10).join(' ')), 'Expected two custom decisions.');
    const decisions = {};
    for (const [j, rule] of (custom ? [...rules, 'custom'] : rules).entries()) {
      decisions[rule] = {stale: fields[4 + 2*j] === '1', valid: fields[5 + 2*j] === '1'};
    }
    return {gap, slot: +fields[1], gen: +fields[2], ticket: +fields[3], decisions, raw};
  }

  const plan = Array.from({length: last}, (_, i) => expected(i + 1));
  const sum = plan.flat().reduce((n, field) => Math.imul(n ^ field, 16777619) >>> 0, 2166136261);
  const digest = sum.toString(16).padStart(8, '0');
  const failures = plan.filter(f => f[4] || !f[5] || f[6] || !f[7] || f[8] || !f[9]);
  const totals = rules.map((_, i) => plan.reduce((n, f) => n + f[4 + i*2] + (1 - f[5 + i*2]), 0));

  function parse({raw, source, run, cpu, arch, line = 1}) {
    need(typeof raw === 'string' && raw.length < 100000, 'Invalid transcript size.');
    need([1, 2].includes(cpu) && ['x86_64', 'aarch64le'].includes(arch), 'Unexpected QNX target.');
    need(/^[a-f0-9]{64}$/.test(source) && /^[a-f0-9]{32}$/.test(run), 'Invalid source or run ID.');
    const lines = raw.replaceAll('\r\n', '\n').split('\n');
    let i = 0;
    const header = ['PULSE-SWEEP', 2, 'QNX', '8.0.0', arch, cpu, source, run, repeats].join(' ') + ' ';
    const start = lines[i++];
    const observer = start.slice(header.length);
    need(start.startsWith(header) && /^[1-9]\d{0,9}$/.test(observer), 'Wrong target, source or run ID.');
    const pids = new Set([observer]), trials = [], rows = [];
    for (let n = 1; n <= repeats; n++) {
      const mode = (n - 1) % 4;
      const mark = (lines[i++] || '').match(/^TRIAL ([1-9]\d*) ([1-9]\d{0,9}) ([0-3])$/);
      need(mark && mark[1] === String(n) && +mark[3] === mode, 'Missing trial or wrong pause schedule at ' + n);
      const sender = mark[2];
      need(!pids.has(sender), 'Expected a fresh sender at trial ' + n);
      pids.add(sender);
      const errors = [];
      for (const [gap] of n === 1 ? plan : failures) {
        const location = line + i;
        const r = {...row(lines[i++] ?? '', gap), line: location};
        if (n === 1) rows.push(r);
        if (rules.some(k => r.decisions[k].stale || !r.decisions[k].valid)) errors.push(r);
      }
      const check = ['CHECK', last, ...totals, digest].join(' ') + ' ';
      const result = lines[i++] || '';
      const paused = result.slice(check.length);
      const delay = [0, 1, 1, 2][mode] * 1e6;
      need(result.startsWith(check) && /^(0|[1-9]\d{0,10})$/.test(paused) &&
        (delay ? +paused >= delay && +paused < 30e9 : paused === '0'), 'Bad count, checksum or pause at trial ' + n);
      trials.push({n, mode, sender: +sender, errors, paused: +paused, check: result});
    }
    need(lines[i++] === 'END' && lines[i] === '' && i === lines.length - 1, 'Missing end or extra data.');
    return {observer: +observer, rows, trials, digest};
  }

  // Repeats test stability. They don't create new test identities. For each
  // vCPU configuration export one case per (request, stale/current) pair.
  function report(boots, rule) {
    need(rules.includes(rule), 'Choose 8, 9 or lease.');
    const tests = [];
    let trials = 0, failedTrials = 0;
    for (const boot of boots) {
      const suite = 'hub.pulse.qnx.' + boot.arch + '.cpu' + boot.cpu;
      for (const r of boot.rows) {
        const {stale, valid} = r.decisions[rule], id = 'R' + (41 + r.gap);
        tests.push({suite, name: id + '.stale', failure: stale && 'R41 was accepted as ' + id},
          {suite, name: id + '.current', failure: !valid && 'Current alert ' + id + ' was dropped'});
      }
      trials += boot.trials.length;
      failedTrials += boot.trials.filter(t => t.errors.some(r =>
        r.decisions[rule].stale || !r.decisions[rule].valid)).length;
    }
    const failed = tests.filter(t => t.failure);
    need(trials > 0 && tests.length > 0 && (failed.length ? failedTrials === trials : !failedTrials),
      'Inconsistent sweep.');
    return {tests, failed, trials, failedTrials};
  }
  function junit(boots, rule) {
    const {tests, failed} = report(boots, rule);
    return ['<?xml version="1.0" encoding="UTF-8"?>',
      '<testsuite name="QNX pulse sweep" tests="' + tests.length + '" failures="' + failed.length + '">',
      ...tests.map(t => '  <testcase classname="' + t.suite + '" name="' + t.name + '">' +
        (t.failure ? '<failure message="' + t.failure + '"/>' : '') + '</testcase>'),
      '</testsuite>', ''].join('\n');
  }
  function receipt(boots, {rule, cpu, trial, gap}) {
    const boot = boots.find(b => b.cpu === cpu);
    const t = boot?.trials[trial - 1];
    need(t && t.n === trial, 'Unknown boot or trial.');
    const r = (trial === 1 ? boot.rows : t.errors).find(item => item.gap === gap);
    need(r, 'This trial did not print that row.');
    const {tests, failed, trials, failedTrials} = report(boots, rule);
    return {
      schema: 'qnx-hub/pulse-sweep/1', selection: {rule, cpu, trial, gap},
      manifests: boots.map(b => b.pin), source: boot.source, run: boot.run, program: boot.program,
      line: r.line, row: r.raw, check: t.check, result: r.decisions[rule],
      trials, failedTrials, checks: tests.length, failures: failed.map(f => f.suite + '::' + f.name)
    };
  }
  function restore(boots, text) {
    need(typeof text === 'string' && text.length < 8192, 'Expected a small JSON review.');
    const saved = JSON.parse(text);
    const actual = receipt(boots, saved.selection);
    need(JSON.stringify(saved) === JSON.stringify(actual), 'Review does not match these recordings.');
    return actual;
  }
  globalThis.PulseSweep = {rules, last, repeats, row, parse, report, junit, receipt, restore};
})();
