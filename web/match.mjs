// Pure source inspection shared by the browser and CLI. Paths are display labels.
export const SOURCE_LIMITS = Object.freeze({
  files: 100,
  fileBytes: 1024 * 1024,
  totalBytes: 4 * 1024 * 1024,
  pathLength: 1024,
  hitsPerStep: 5,
  compatibilityHints: 24,
});

const withReentrant = (...apis) => apis.flatMap(api => [api, api + "_r"]);
const calls = new Map();
const byStep = {
  ipc: withReentrant(
    "MsgSend", "MsgSendv", "MsgSendsv", "MsgSendvs",
    "MsgSendnc", "MsgSendvnc", "MsgSendsvnc", "MsgSendvsnc",
    "MsgReceive", "MsgReceivev", "MsgReply", "MsgReplyv", "MsgError",
    "MsgRead", "MsgReadv", "MsgWrite", "MsgWritev", "MsgInfo",
  ),
  pulse: [
    ...withReentrant("MsgSendPulse", "MsgSendPulsePtr", "MsgReceivePulse"),
    "SIGEV_PULSE_INIT", "SIGEV_PULSE_INT_INIT", "SIGEV_PULSE_PTR_INIT",
    "ChannelCreatePulsePool", "pulse_attach", "pulse_detach",
  ],
  clock: [
    "clock_gettime", "clock_getres", "clock_nanosleep", "nanosleep", "ClockCycles",
    ...withReentrant("ClockTime", "ClockPeriod", "TimerTimeout"),
    "std::chrono::steady_clock::now", "std::chrono::system_clock::now",
    "std::chrono::high_resolution_clock::now",
  ],
  mutex: [
    "pthread_mutex_init", "pthread_mutex_lock", "pthread_mutex_trylock",
    "pthread_mutex_timedlock", "pthread_mutex_clocklock", "pthread_mutex_unlock",
    "pthread_mutex_destroy", "mtx_init", "mtx_lock", "mtx_trylock", "mtx_timedlock",
    "mtx_unlock", "mtx_destroy", ...withReentrant("SyncMutexLock", "SyncMutexUnlock"),
  ],
  pipe: ["pipe", "pipe2", "mkfifo", "mkfifoat"],
  shm: [
    "shm_open", "shm_unlink", "shm_ctl", "shm_ctl_special", "shm_create_handle",
    "shm_open_handle", "shm_open_handle_pid", "shmget", "shmat", "shmdt", "shmctl",
    "mmap", "mmap64",
  ],
};
for (const [step, names] of Object.entries(byStep)) {
  for (const name of names) calls.set(name, step);
}

const locks = new Set([
  "PTHREAD_MUTEX_INITIALIZER", "std::mutex", "std::recursive_mutex", "std::timed_mutex",
  "std::recursive_timed_mutex", "std::lock_guard", "std::unique_lock", "std::scoped_lock",
]);

// Discard comments and literals together so e.g. "//" never starts a comment.
// Keep physical line breaks, including escaped newlines and C++ raw strings.
const trivia = new RegExp([
  /\/\/(?:\\\n|[^\n])*/,
  /\/\*[\s\S]*?(?:\*\/|$)/,
  /(?:u8?|U|L)?R"([^\s()\\]{0,16})\([\s\S]*?(?:\)\1"|$)/,
  /"(?:\\[\s\S]|[^"\\\n])*"?/,
  /(?<=\d)'(?=\d)/, // C++ digit separator
  /'(?:\\[\s\S]|[^'\\\n])*'?/,
].map(pattern => pattern.source).join("|"), "g");
const blank = text => text.replace(/[^\n]+/g, " ");
const tokens = /\b(?:return|co_return|co_await|throw|else|do)\b|[\p{ID_Continue}$]+(?:\s*::\s*[\p{ID_Continue}$]+)*|::|->|\S/gu;

function looksDeclared(previous) {
  if (previous === "." || previous === "->") return true;
  // A type or typedef immediately before the name usually means a prototype.
  return /[\p{ID_Continue}$]$/u.test(previous) &&
    !/^(return|co_return|co_await|throw|else|do)$/.test(previous);
}

// Lexical hints only. No preprocessor evaluation, includes, or symbol resolution.
function scan(source, record) {
  const code = source.replace(/\r\n?/g, "\n").replace(trivia, blank)
    .replace(/^[^\S\n]*#(?:\\\n|[^\n])*/gm, blank);
  let line = 1;
  let newline = code.indexOf("\n");
  let previous = "";
  let candidate;
  let mapping;
  for (const { 0: raw, index } of code.matchAll(tokens)) {
    while (newline !== -1 && newline < index) {
      line++;
      newline = code.indexOf("\n", newline + 1);
    }
    const api = raw.includes("::") ? raw.replace(/\s+/g, "") : raw;
    if (candidate && api === "(") {
      if (candidate.api === "mmap" || candidate.api === "mmap64") {
        mapping = { ...candidate, depth: 0 };
      } else {
        record(candidate);
      }
    }
    candidate = undefined;

    // Memory maps are also used for private buffers. Require explicit sharing.
    if (mapping) {
      if (api === "(") mapping.depth++;
      if (api === "MAP_SHARED" || api === "MAP_SHARED_VALIDATE") {
        record({ step: "shm", api: mapping.api, line: mapping.line });
        mapping = undefined;
      } else if (api === ";" || (api === ")" && --mapping.depth === 0)) {
        mapping = undefined;
      }
    }
    const step = calls.get(api);
    if (step && !looksDeclared(previous)) candidate = { step, api, line };
    if (locks.has(api) && previous !== "using") record({ step: "mutex", api, line });
    previous = api;
  }
}

function checkSources(files) {
  const { fileBytes, totalBytes, pathLength } = SOURCE_LIMITS;
  if (!Array.isArray(files)) throw new TypeError("Expected an array of source files.");
  if (files.length > SOURCE_LIMITS.files) {
    throw new RangeError("Select at most " + SOURCE_LIMITS.files + " files.");
  }
  const encoder = new TextEncoder();
  let total = 0;
  for (const [index, file] of files.entries()) {
    const label = "Source " + (index + 1);
    if (typeof file?.path !== "string" || file.path.length > pathLength ||
        !file.path.trim() || /[\x00-\x1f\x7f]/.test(file.path)) {
      throw new TypeError(label + " needs a valid path of at most " + pathLength + " characters.");
    }
    if (typeof file.text !== "string" || file.text.includes("\0")) {
      throw new TypeError(label + " must contain source text without binary NUL characters.");
    }
    const bytes = file.text.length > fileBytes ? Infinity : encoder.encode(file.text).length;
    if (bytes > fileBytes) throw new RangeError(label + " exceeds the 1 MiB file limit.");
    total += bytes;
    if (total > totalBytes) throw new RangeError("Selected source files exceed 4 MiB in total.");
  }
}

// A directive can identify target-specific code even when the file makes no
// calls we can probe. Keep this evidence separate from the recipe scores.
const qnxHeaders = new Set([
  "sys/neutrino.h", "sys/dispatch.h", "sys/iofunc.h", "sys/iomsg.h",
  "sys/resmgr.h", "sys/syspage.h", "sys/procmgr.h", "screen/screen.h",
]);
const linuxHeaders = new Set([
  "sys/epoll.h", "sys/eventfd.h", "sys/inotify.h", "sys/signalfd.h",
  "sys/timerfd.h", "linux/input.h", "linux/i2c-dev.h", "linux/videodev2.h",
]);
const hardwareHeaders = new Map([
  ["rpi_gpio.h", "Check GPIO pin changes against a virtual output trace, then confirm the pin mapping on the Raspberry Pi board."],
  ["rpi_i2c.h", "Replay a recorded I²C response trace and verify the bus and device address on the Raspberry Pi board."],
  ["rpi_spi.h", "Compare SPI requests and replies with a recorded trace. Check the selected bus and device on the Raspberry Pi board."],
  ["rpi_ws281x.h", "Check the virtual LED colors and order against expected frames. Verify physical output on the Raspberry Pi board."],
]);

function maskDirectiveTrivia(token) {
  if (token.startsWith("/")) return blank(token);
  // Retain only recognized quoted includes. Arbitrary literal text and
  // private include names must never appear in a finding.
  const name = token.slice(1, -1);
  if (token.startsWith('"') && token.endsWith('"') &&
      (qnxHeaders.has(name) || linuxHeaders.has(name) || hardwareHeaders.has(name))) {
    return "<" + name + ">";
  }
  return token.replace(/[^\n]+/g, "@");
}

function directiveHint(directive) {
  const conditional = /^#\s*(?:if|elif)(?:n?def)?\b.*?(?<![\p{ID_Continue}$])(__QNXNTO__|__QNX__)(?![\p{ID_Continue}$])/u.exec(directive);
  if (conditional) {
    const macro = conditional[1];
    return {
      kind: "qnx-conditional", label: macro + " target check",
      detail: macro === "__QNXNTO__"
        ? "QNX SDP 8 marks this macro deprecated. Review the branch against __QNX__ and test the target build."
        : "Compare the active QNX and host branches. Test the QNX build with the same inputs.",
    };
  }
  const header = /^#\s*include\s*<([^>]+)>\s*$/.exec(directive)?.[1];
  if (hardwareHeaders.has(header)) return {
    kind: "hardware-header", label: header, detail: hardwareHeaders.get(header),
  };
  if (qnxHeaders.has(header)) return {
    kind: "qnx-header", label: header,
    detail: "Check the QNX SDK include path and compile this file for the intended target.",
  };
  if (linuxHeaders.has(header)) return {
    kind: "linux-header", label: header,
    detail: "Check whether this Linux header is active on QNX. Verify target support or review the platform-specific alternative.",
  };
}

export function inspectCompatibility(files) {
  checkSources(files);
  const hints = [];
  for (const { path, text } of files) {
    const code = text.replace(/\r\n?/g, "\n").replace(trivia, maskDirectiveTrivia);
    const seen = new Set();
    let line = 1, cursor = 0;
    for (const { 0: raw, index } of code.matchAll(/^[^\S\n]*#(?:\\\n|[^\n])*/gm)) {
      const hint = directiveHint(raw.trimStart().replace(/\\\n/g, ""));
      if (!hint || seen.has(hint.label)) continue;
      seen.add(hint.label);
      while (cursor < index) if (code[cursor++] === "\n") line++;
      hints.push({ path, line, ...hint });
      if (hints.length === SOURCE_LIMITS.compatibilityHints) return hints;
    }
  }
  return hints;
}

export function matchSources(files, recipes) {
  checkSources(files);
  if (!Array.isArray(recipes)) throw new TypeError("Expected an array of recipes.");
  const hits = [];
  const found = new Map();
  for (const { path, text } of files) {
    scan(text, ({ step, api, line }) => {
      const count = found.get(step) ?? 0;
      if (count >= SOURCE_LIMITS.hitsPerStep) return;
      hits.push({ step, api, path, line });
      found.set(step, count + 1);
    });
  }

  // Sørensen–Dice similarity balances coverage and extra steps. Repetition
  // never changes the score, and 100 means exactly the same set of steps.
  const matches = [];
  for (const recipe of recipes) {
    const steps = recipe.steps.filter(step => found.has(step));
    if (!steps.length) continue;
    const score = Math.round(200 * steps.length / (recipe.steps.length + found.size));
    matches.push({ id: recipe.id, steps, score });
  }
  matches.sort((a, b) => b.score - a.score || b.steps.length - a.steps.length ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { files: files.length, hits, matches };
}

// Cover all recognized API families even when the closest catalog entry
// is only a partial match. The draft carries no code, paths or identifiers.
export function composeMatch(result) {
  const found = new Set(result.hits.map(h => h.step));
  const steps = ['clock','mutex','pipe','shm','ipc','pulse'].filter(id => found.has(id));
  if (!steps.length) throw new Error('No supported API families detected. Select probes in the Builder.');
  const names = {clock:'clock',mutex:'mutex',pipe:'pipe',shm:'shared memory',ipc:'messages',pulse:'pulses'};
  const native = found.has('ipc') || found.has('pulse');
  return {
    id:'matched-'+steps.join('-'), name:native?'QNX source checks':'Portable source checks',
    version:'1.0.0', author:'Local author',
    description:'Measure the system operations matched to this source — '+steps.map(id=>names[id]).join(', ')+'.',
    category:native?'IPC':'Diagnostics', steps, samples:500, budgetNs:{}
  };
}
