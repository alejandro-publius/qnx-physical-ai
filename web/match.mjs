// Pure source inspection shared by the browser and CLI. Paths are display labels.
export const SOURCE_LIMITS = Object.freeze({
  files: 100,
  fileBytes: 1024 * 1024,
  totalBytes: 4 * 1024 * 1024,
  pathLength: 1024,
  hitsPerStep: 5,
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
// Preserve offsets as well as physical lines. Source maps use the position
// of a real call's opening parenthesis to inspect literal resource names.
const blank = text => text.replace(/[^\n]+/g, part=>" ".repeat(part.length));
function visibleCode(source) {
  const masked=source.replace(trivia,blank);
  if(!masked.includes('#'))return masked;
  // Ignore only conditions with a known literal outcome. Retain both arms
  // of build-dependent branches without guessing a compiler configuration.
  const stack=[];
  let visible=true;
  return masked.replace(/^[^\S\n]*#(?:\\\n|[^\n])*|^[^#\n][^\n]*/gm, line=>{
    const directive=/^[^\S\n]*#\s*(\w+)\s*([\s\S]*)/.exec(line);
    if(!directive)return visible?line:blank(line);
    const [,op,value]=directive,condition=value.trim();
    if(['if','ifdef','ifndef'].includes(op)){
      stack.push({parent:visible,taken:op==='if' && condition==='1'});
      if(op==='if' && condition==='0')visible=false;
    }else if(stack.length && (op==='else'||op==='elif')){
      const branch=stack.at(-1);
      visible=branch.parent&&!branch.taken&&(op==='else'||condition!=='0');
      if(condition==='1')branch.taken=true;
    }else if(op==='endif' && stack.length)visible=stack.pop().parent;
    return blank(line);
  });
}
const tokens = /\b(?:return|co_return|co_await|throw|else|do)\b|[\p{ID_Continue}$]+(?:\s*::\s*[\p{ID_Continue}$]+)*|::|->|\S/gu;

function looksDeclared(previous) {
  if (previous === "." || previous === "->") return true;
  // A type or typedef immediately before the name usually means a prototype.
  return /[\p{ID_Continue}$]$/u.test(previous) &&
    !/^(return|co_return|co_await|throw|else|do)$/.test(previous);
}

// Lexical hints only. No preprocessor evaluation, includes, or symbol resolution.
export function scan(source, record, extraCalls) {
  const code = visibleCode(source.replace(/\r\n?/g, "\n"));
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
        record(candidate,index);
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
    const step = calls.get(api) || extraCalls?.get(api);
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

  return {files:files.length,hits,matches:rankProbes(new Set(found.keys()),recipes)};
}

export function rankProbes(found,recipes) {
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
  return matches;
}

// Order shared with the QNX probe recordings. Each bit selects one probe.
export const probeOrder = Object.freeze(['clock','mutex','pipe','shm','ipc','pulse']);

// Cover all recognized API families even when the closest catalog entry
// is only a partial match. The draft carries no code, paths or identifiers.
export function composeMatch(result) {
  return recipeForProbes(result.hits.map(h => h.step));
}

export function recipeForProbes(ids) {
  const found = new Set(ids);
  const steps = probeOrder.filter(id => found.has(id));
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
