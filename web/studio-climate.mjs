// Sensirion SHT3x-DIS §§4.12–13. Use polynomial long division over a whole
// word here, independently of the byte-at-a-time shift register in record.c.
function checksum(word) {
  let remainder = (word ^ 0xff00) << 8;
  for (let bit = 15; bit >= 0; bit--) {
    if (remainder & (0x100 << bit)) remainder ^= 0x131 << bit;
  }
  return remainder;
}

function packet(temperature, humidity) {
  return [temperature, humidity].flatMap(word => [word >> 8, word & 255, checksum(word)]);
}

const room = packet(0x6666, 0x8000);
const controls = {
  clean: room,
  fresh: packet(0x6e66, 0x8000),
  vector: packet(0xbeef, 0xbeef),
  limits: packet(0, 65535),
  write: null,
  read: null,
  recovery: room,
};

function expected(scenario, frame) {
  if (!frame) return { ...scenario, frame, computed: null, sample: null, guarded: null };
  const t = 256 * frame[0] + frame[1], rh = 256 * frame[3] + frame[4];
  const computed = [checksum(t), checksum(rh)];
  const sample = [Math.round(175000 * t / 65535) - 45000, Math.round(100000 * rh / 65535)];
  const valid = frame[2] === computed[0] && frame[5] === computed[1];
  return { ...scenario, frame, computed, sample, guarded: valid ? sample : null };
}

function matches(actual, wanted) {
  if (!wanted || typeof wanted !== 'object') return Object.is(actual, wanted);
  return !!actual && Object.getPrototypeOf(actual) === Object.getPrototypeOf(wanted) &&
    (!Array.isArray(wanted) || actual.length === wanted.length) &&
    Object.keys(actual).length === Object.keys(wanted).length &&
    Object.keys(wanted).every(k => Object.hasOwn(actual, k) && matches(actual[k], wanted[k]));
}

export function validateStudy(study) {
  const flips = Array.from({ length: 48 }, (_, bit) => {
    const frame = [...room];
    frame[Math.floor(bit / 8)] ^= 2 ** (7 - bit % 8);
    return expected({ mode: 'flip', bit }, frame);
  });
  const checks = Object.entries(controls).map(([mode, frame]) => expected({ mode }, frame));
  if (!matches(study, { flips, controls: checks })) throw Error('Unexpected SHT3x frame or reading.');
  const observed = study.flips.filter(run => run.sample && !run.guarded).length;
  return { cases: flips.length, observed, label: 'Damaged frames marked valid' };
}

export function validateScenario(input) {
  const mode = input?.mode, bit = input?.bit;
  if (typeof mode === 'string' && Object.hasOwn(controls, mode) && matches(input, { mode }))
    return { mode };
  if (mode === 'flip' && Number.isInteger(bit) && !Object.is(bit, -0) &&
      bit >= 0 && bit < 48 && matches(input, { mode, bit })) return { mode, bit };
  throw Error('Choose an SHT3x control or a bit from 0 to 47.');
}

export function recording(study, scenario) {
  return scenario.mode === 'flip' ? study.flips[scenario.bit]
    : study.controls.find(run => run.mode === scenario.mode);
}

const number = milli => (milli / 1000).toFixed(3);
const hex = byte => byte.toString(16).toUpperCase().padStart(2, '0');
const channel = ['Temperature', 'Relative humidity'];
const failure = {
  write: 'The measurement command failed. No read followed.',
  read: 'The read failed. No bytes arrived.',
};

export function describeScenario(study, input) {
  const run = recording(study, validateScenario(input));
  if (!run.sample) return (run.mode === 'write' ? 'Write' : 'Read') +
    ' failed. Both the sample and the guard rejected the reading.';
  const values = number(run.sample[0]) + ' °C and ' + number(run.sample[1]) + '% RH';
  if (run.guarded) return 'The sample and the guard accepted ' + values + '. Both checksums match.';
  const i = Math.floor(run.bit / 24);
  return 'The sample accepted ' + values + '. The guard rejected the frame because the ' +
    channel[i].toLowerCase() + ' checksum was ' + hex(run.frame[i * 3 + 2]) +
    ' instead of ' + hex(run.computed[i]) + '.';
}

const presets = {
  flip: 'Flip one bit',
  clean: 'Clean frame',
  fresh: 'Changed temperature, matching CRC',
  vector: 'Datasheet test word',
  limits: 'Raw counts at both limits',
  write: 'Refuse measurement command',
  read: 'Refuse read',
  recovery: 'Recover after a failed read',
};
const notes = {
  clean: 'Both words carry their original checksums. Try changing a bit in the temperature word.',
  fresh: 'The warmer reading now carries the correct checksum. A CRC cannot tell whether the room really got warmer.',
  vector: 'Sensirion’s example word BE EF has checksum 92. Both channels carry that word here.',
  limits: 'The raw words are 0 and 65,535. These test conversion limits and may fall outside the sensor’s operating range.',
  ...failure,
  recovery: 'The same sample reads a clean frame on the next attempt after a failed read.',
};
const fields = ['High', 'Low', 'CRC'];
const indexOfByte = bit => Math.floor(bit / 8);
const byteName = i => channel[Math.floor(i / 3)] + ' ' + (i % 3 === 2 ? 'CRC' : fields[i % 3].toLowerCase() + ' byte');

function instrument(label, i) {
  const mark = i === 0
    ? 'M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0ZM12 9v9m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0'
    : 'M12 2C9 7 5 10 5 14a7 7 0 0 0 14 0c0-4-4-7-7-12ZM8.5 14a3.5 3.5 0 0 0 3.5 3.5';
  return `<div class="cl-channel">
    <div class="cl-name">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="${mark}"/></svg>${label}
    </div>
    <div class="cl-value"><span></span> <small>${i === 0 ? '°C' : '%'}</small></div>
    <div class="cl-reference"></div>
    <div class="cl-word" role="group" aria-label="${label} bytes">
      ${fields.map((field, j) => `<button type="button" data-byte="${i * 3 + j}">
        <span></span><small>${field}</small></button>`).join('')}
    </div>
    <div class="cl-crc"></div>
  </div>`;
}

const start = { mode: 'flip', bit: 4 };

export function mountDevice({ main, study, initial, changed }) {
  validateStudy(study);
  let scenario = validateScenario(initial === undefined ? start : initial);
  const root = document.createElement('div');
  root.className = 'cl-lab';
  root.innerHTML = `<section class="cl-screen" aria-label="Recorded SHT3x measurement">
    <div class="row spread wrap"><h3>Sensor reading</h3><strong class="cl-status"></strong></div>
    <div class="cl-panes" id="climate-reading">${channel.map(instrument).join('')}</div>
    <div class="cl-result" role="status" aria-atomic="true">
      <strong></strong><p></p>
    </div>
  </section>
  <section class="cl-input">
    <div class="row spread wrap"><h3>Packet controls</h3>
      <button type="button" id="climate-control">Clean frame</button>
    </div>
    <label>Test case<select id="climate-mode">${Object.entries(presets)
      .map(([value, title]) => `<option value="${value}">${title}</option>`).join('')}</select></label>
    <div class="cl-editor">
      <label>Byte<select id="climate-byte">${room.map((_, i) =>
        `<option value="${i}">${byteName(i)}</option>`).join('')}</select></label>
      <div class="cl-bit-label">Choose a bit to flip</div>
      <div class="cl-bits" role="group" aria-label="Select a bit in this byte">
        ${Array.from({ length: 8 }, (_, i) => `<button type="button" data-bit="${i}">
          <small>${7 - i}</small><span></span></button>`).join('')}
      </div>
    </div>
    <p class="cl-note"></p>
    <button type="button" class="cl-return">Flip a temperature bit</button>
  </section>`;
  const el = selector => root.querySelector(selector);
  const mode = el('#climate-mode'), byte = el('#climate-byte');
  const clean = recording(study, { mode: 'clean' });
  function show(next) {
    scenario = validateScenario(next);
    const run = recording(study, scenario);
    const flip = run.mode === 'flip';
    const selected = flip ? indexOfByte(run.bit) : -1;
    const guard = Boolean(run.guarded);
    mode.value = run.mode;
    el('.cl-status').textContent = run.sample ? 'Sample accepted' : 'Sample rejected';
    root.querySelectorAll('.cl-channel').forEach((pane, i) => {
      const at = i * 3;
      const mismatch = run.frame && run.frame[at + 2] !== run.computed[i];
      const different = flip && run.sample[i] !== clean.sample[i];
      pane.classList.toggle('cl-changed', different);
      pane.querySelector('.cl-value span').textContent = run.sample ? number(run.sample[i]) : '—';
      pane.querySelector('.cl-reference').textContent = flip
        ? 'Clean ' + number(clean.sample[i]) + (i ? '%' : ' °C') : '';
      pane.querySelectorAll('button').forEach((button, j) => {
        const index = at + j;
        const text = run.frame ? hex(run.frame[index]) : '—';
        button.disabled = !flip && run.mode !== 'clean';
        button.querySelector('span').textContent = text;
        button.setAttribute('aria-pressed', selected === index);
        button.setAttribute('aria-label', byteName(index) + ' ' + text);
      });
      const crc = pane.querySelector('.cl-crc');
      crc.classList.toggle('cl-bad', Boolean(mismatch));
      crc.textContent = !run.frame ? 'No frame' : mismatch
        ? 'CRC mismatch · need ' + hex(run.computed[i]) : 'CRC matches';
    });
    el('.cl-result').classList.toggle('cl-bad', !guard);
    el('.cl-result strong').textContent = guard ? 'Guard accepted' : 'Guard rejected';
    el('.cl-result p').textContent = describeScenario(study, scenario);
    el('.cl-editor').hidden = !flip;
    el('.cl-return').hidden = flip;
    if (flip) {
      byte.value = selected;
      const before = room[selected], after = run.frame[selected];
      root.querySelectorAll('.cl-bits button').forEach((button, i) => {
        const value = (after >> (7 - i)) & 1;
        button.setAttribute('aria-label', 'Flip bit ' + (7 - i) + ', currently ' + value);
        button.setAttribute('aria-pressed', i === run.bit % 8);
        button.querySelector('span').textContent = value;
      });
      el('.cl-note').textContent = 'Bit ' + (7 - run.bit % 8) + ' changes ' + hex(before) +
        ' to ' + hex(after) + (selected % 3 === 2
        ? '. Only the checksum changes.' : '. The checksum stays the same.');
    } else {
      el('.cl-note').textContent = notes[run.mode];
    }
    changed({ ...scenario });
  }
  function chooseByte(index) {
    show({ mode: 'flip', bit: index * 8 + (scenario.bit ?? start.bit) % 8 });
  }
  mode.onchange = () => show(mode.value === 'flip' ? start : { mode: mode.value });
  byte.onchange = () => chooseByte(Number(byte.value));
  el('#climate-control').onclick = () => show({ mode: 'clean' });
  el('.cl-return').onclick = () => {
    show(start);
    byte.focus();
  };
  root.querySelectorAll('[data-byte]').forEach(button => {
    button.onclick = () => chooseByte(Number(button.dataset.byte));
  });
  root.querySelectorAll('[data-bit]').forEach(button => {
    button.onclick = () => show({ mode: 'flip', bit: 8 * Number(byte.value) + Number(button.dataset.bit) });
  });
  main.replaceChildren(root);
  show(scenario);
  return () => root.remove();
}
