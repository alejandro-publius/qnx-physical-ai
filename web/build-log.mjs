// Shared by the browser and CLI. Treat every byte in a log as untrusted text.
export const BUILD_LOG_BYTES = 4 * 1024 * 1024;
export const BUILD_EXAMPLE = Object.freeze({
  before: `[1/3] Building C object events.o
src/events.c:7:10: fatal error: sys/epoll.h: No such file or directory
[2/3] Building C object stats.o
src/stats.c:17:9: warning: unused variable 'rate' [-Wunused-variable]
ninja: build stopped: subcommand failed.`,
  after: `[1/3] Building C object events.o
[2/3] Building C object stats.o
src/stats.c:19:9: warning: unused variable 'rate' [-Wunused-variable]
[3/3] Linking C executable telemetry
ntoaarch64-ld: src/events.c:42: undefined reference to \`socket'
ntoaarch64-ld: src/events.c:42: undefined reference to \`socket'
collect2: error: ld returned 1 exit status
ninja: build stopped: subcommand failed.`,
});

const qnx = 'https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.';
const compiler = qnx + 'utilities/topic/q/qcc.html';
const linking = qnx + 'prog/topic/devel_LINKINGYOUR.html';
const setup = qnx + 'prog/topic/devel_OS_version.html';
const cmake = 'https://cmake.org/cmake/help/latest/manual/cmake-toolchains.7.html#cross-compiling-for-qnx';
const guides = {
  environment: ['Check the SDP environment',
    'In the build shell, source qnxsdp-env.sh on Linux or run qnxsdp-env.bat on Windows. Check that PATH, QNX_HOST and QNX_TARGET refer to the same SDP installation.', setup],
  variant: ['Check the compiler target',
    'Compare the requested variant with qcc -V in the build shell. Check the architecture and spelling in the toolchain file and the actual compile and link commands.', compiler],
  license: ['Check license access',
    'Verify that the account running the build has a valid QNX license. For a floating license, check availability and the configured queue timeout.', compiler],
  option: ['Check driver options',
    'Compare the rejected flag with the qcc options. Check which build setting supplied it and whether it belongs to a particular compiler phase.', compiler],
  epoll: ['Review the event loop',
    'If this is a QNX port, isolate the Linux epoll path. Check whether poll() covers the events, timeout and wakeup behavior you need. Test those semantics on the target.', qnx + 'lib_ref/topic/p/poll.html'],
  neutrino: ['Locate the QNX headers',
    'Check whether this file should build on the host. For QNX, verify that qcc uses the intended SDP and that QNX_TARGET contains usr/include/sys/neutrino.h.', setup],
  header: ['Check header search paths',
    'Check the include spelling and generated headers. For a QNX build, compare the -I search order with the selected target headers and look for host-only directories.', compiler],
  socket: ['Check the socket library',
    'For QNX, check that the final link includes -lsocket after the objects that use it. Verify that the selected libsocket matches the target architecture.', linking],
  library: ['Locate the target library',
    'Check the library name, -L search order and target architecture. Confirm the selected SDP or dependency build provides the matching library.', compiler],
  architecture: ['Compare object architectures',
    'Compare the qcc target variant across objects, archives and the final link. Rebuild any host or stale objects in a separate target build directory.', compiler],
  duplicate: ['Find both symbol definitions',
    'Check for an object linked twice or a definition in a shared header. Keep one definition per external symbol and rebuild the affected objects.', linking],
  symbol: ['Locate the symbol definition',
    'Find the object or library that defines the symbol. Check the target ABI, C or C++ linkage and whether the provider library follows its callers on the link line.', compiler],
  link: ['Inspect the link step',
    'Look above the exit status for the first linker diagnostic. Check the actual input objects and search paths in the verbose build output.', compiler],
  configure: ['Review the CMake toolchain',
    'For QNX, check CMAKE_SYSTEM_NAME, the qcc and q++ compiler targets and CMAKE_SYSROOT against QNX_TARGET. Reconfigure in a fresh build directory and inspect the first failing check.', cmake],
  declaration: ['Check the declaration',
    'Check spelling, include order and conditional declarations. Compare the selected language standard and feature macros with the API requirements.', compiler],
  unused: ['Review conditional code',
    'Check which feature flags compile the declaration and its uses. Remove a redundant declaration or keep it in the same conditional branch as its use.', compiler],
  compile: ['Inspect the source location',
    'Start with the first error in this translation unit. Check the preceding declaration, active language mode and any warning promoted to an error. Rebuild to separate follow-on diagnostics.', compiler],
};

export function buildGuide(code) {
  const [title, check, url] = guides[code];
  return { title, check, url };
}

function classify(stage, message) {
  if (stage === 'configure') return 'configure';
  if (stage === 'link') {
    if (/incompatible|wrong format|file format|architecture mismatch|wrong ELF class/i.test(message)) return 'architecture';
    if (/cannot find|library not found|unable to find library|cannot open -l/i.test(message)) return 'library';
    if (/multiple definition|duplicate symbol/i.test(message)) return 'duplicate';
    if (/undefined (?:reference|symbol)|unresolved external/i.test(message))
      return /\b_?(?:socket|connect|bind|listen|accept|getaddrinfo|recvfrom|sendto)\b/.test(message) ? 'socket' : 'symbol';
    return 'link';
  }
  if (/licen[cs]e/i.test(message) && stage === 'driver') return 'license';
  if (/QNX_(?:HOST|TARGET)|(?:qcc|q\+\+).*not found|command not found.*(?:qcc|q\+\+)/i.test(message)) return 'environment';
  if (/unknown target|target (?:configuration|variant)|\bgcc_nto|invalid target/i.test(message)) return 'variant';
  if (/unknown (?:argument|option)|unrecognized (?:command.line )?option|unsupported option/i.test(message)) return 'option';
  if (/file not found|No such file|cannot open include/i.test(message)) {
    if (/sys[/\\]neutrino\.h/.test(message)) return 'neutrino';
    if (/sys[/\\]epoll\.h/.test(message)) return 'epoll';
    if (stage === 'compile' || /\.h\b/.test(message)) return 'header';
  }
  if (/undeclared|implicit declaration|unknown type name|not declared/i.test(message)) return 'declaration';
  if (/unused (?:variable|parameter|function)|-Wunused/.test(message)) return 'unused';
  return 'compile';
}

function finding(stage, message, severity = 'error', file, line, column) {
  return {
    stage, severity: /warning/i.test(severity) ? 'warning' : 'error',
    file: file?.trim().replaceAll('\\', '/').replace(/^\.\//, '') || null,
    line: line ? Number(line) : null, column: column ? Number(column) : null,
    message, code: classify(stage, message),
  };
}

const linkProblem = /^(?:undefined (?:reference|symbol)\b|unresolved external|cannot find |unable to find library|multiple definition|duplicate symbol|library not found|file format|skipping incompatible|cannot open output file|error adding symbols|wrong ELF class)/i;
const linkDriver = /^(?:.*[/\\])?(?:[\w.+-]*-)?ld(?:\.lld|\.bfd|\.gold|64)?(?:\.exe)?:\s*/i;
const compilerDriver = /^(?:.*[/\\])?(?:[\w.+-]*-)?(?:qcc|q\+\+|cc|cc1|cc1plus|c\+\+|gcc|g\+\+|clang|clang\+\+)(?:-\d+)?(?:\.exe)?:\s*/i;
const level = /^(fatal error|error|warning):\s*(.+)$/i;

function parseLine(text, lines, i) {
  if (!text || /^(?:\d+\s*\||\||#include\b|\^)/.test(text)) return;
  const cm = /^CMake (Error|Warning)(?: \(dev\))?(?: (?:at|in) (.+?)(?::(\d{1,9}))?(?: \([^()]+\))?)?:(?:\s+(.*))?$/i.exec(text);
  if (cm) {
    // Pull a short indented explanation. Still scan nested compiler output separately.
    const pieces = [cm[4]];
    for (let j = i + 1; j < i + 6 && /^\s+\S/.test(lines[j] || ''); j++)
      pieces.push(lines[j].trim());
    const message = pieces.filter(Boolean).join(' ').slice(0, 1024) || 'CMake ' + cm[1];
    return finding('configure', message, cm[1], cm[2], cm[3]);
  }
  if (/(?:^|\s|[/\\])(?:qcc|q\+\+)(?:\.exe)?: (?:command )?not found$|^.*command not found: (?:qcc|q\+\+)$/i.test(text))
    return finding('driver', text);
  const linker = linkDriver.test(text);
  const driver = !linker && compilerDriver.test(text);
  const body = linker ? text.replace(linkDriver, '') : driver ? text.replace(compilerDriver, '') : text;
  const loc = /^(.+?):(\d{1,9}):(?:(\d{1,9}):)?\s*(.+)$/.exec(body);
  const rest = loc ? loc[4] : body;
  const explicit = level.exec(rest);
  const message = explicit ? explicit[2] : rest;
  const object = /^((?:[a-zA-Z]:[/\\])?.+?):(?:\([^)]*\):)?\s*(.+)$/.exec(message.replace(/^.+?\.o:(?=[^:\s]+\.\w+:)/, ''));
  if (object && linkProblem.test(object[2]))
    return finding('link', object[2], explicit?.[1], loc?.[1] || object[1], loc?.[2], loc?.[3]);
  if ((linkProblem.test(message) && (!driver || !/^cannot find /i.test(message))) || (linker && explicit))
    return finding('link', message, explicit?.[1], loc?.[1], loc?.[2], loc?.[3]);
  if (explicit)
    return finding(loc || !driver ? 'compile' : 'driver', message, explicit[1], loc?.[1], loc?.[2], loc?.[3]);
  if (driver && /^(?:unknown|unable|invalid|cannot|could not|no such|fatal|license|failed|QNX_)/i.test(body))
    return finding('driver', body);
  if (/^(?:QNX_HOST|QNX_TARGET)\b.*(?:not (?:set|defined)|unset|missing)/i.test(text))
    return finding('driver', text);
  const apple = /^"([^"]+)", referenced from:/.exec(text);
  if (apple) return finding('link', 'Undefined symbol ' + apple[1]);
}

function identity(item, exact) {
  return JSON.stringify([item.stage, item.severity, item.file, item.message,
    ...(exact ? [item.line, item.column] : [])]);
}

function scan(text) {
  if (typeof text !== 'string' || !text.trim()) throw Error('Choose or paste a nonempty build log.');
  if (text.length > BUILD_LOG_BYTES || new TextEncoder().encode(text).length > BUILD_LOG_BYTES)
    throw Error('Choose a smaller log, up to 4 MiB per build.');
  if (/[\0\uFFFD]/.test(text)) throw Error('Use a plain UTF-8 log without binary or replacement characters.');
  const lines = text.split(/\r\n?|\n/, 100002);
  if (!lines.at(-1)) lines.pop();
  if (lines.length > 100000) throw Error('Choose an excerpt with at most 100,000 lines.');
  const summary = { lines: lines.length, errors: 0, warnings: 0, duplicates: 0, skipped: 0 };
  const unique = new Map();
  let linkExit;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > 8192) {
      summary.skipped++;
      lines[i] = '';
    } else {
      lines[i] = lines[i].replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '')
        .replace(/[\x00-\x08\x0B-\x1F\x7F-\x9F\u202a-\u202e\u2066-\u2069]/g, '')
        .replace(/^\s*\[(?:cmake|build|\d+\/\d+)\] ?/i, '');
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^(?:collect2: error: ld returned|.*?clang(?:\+\+)?: error: linker command failed|ld: symbol\(s\) not found)/.test(line)) {
      linkExit ??= { ...finding('link', line), logLine: i + 1, occurrences: 1 };
      continue;
    }
    const item = parseLine(line, lines, i);
    if (!item) continue;
    const key = identity(item, true);
    if (unique.has(key)) {
      unique.get(key).occurrences++;
      summary.duplicates++;
    } else {
      if (unique.size >= 2000) throw Error('Over 2,000 distinct diagnostics. Choose a shorter excerpt.');
      unique.set(key, { ...item, logLine: i + 1, occurrences: 1 });
    }
  }
  const findings = [...unique.values()];
  if (linkExit && !findings.some(item => item.stage === 'link' && item.severity === 'error'))
    findings.push(linkExit);
  for (const item of findings) summary[item.severity + 's']++;
  return { summary, findings };
}

// Match exact locations first. Pair a moved diagnostic only when just one
// unmatched instance of that message and file remains on each side.
function unmatchedByMessage(items) {
  const map = new Map();
  for (const item of items) {
    const key = identity(item, false);
    map.set(key, map.has(key) ? null : item);
  }
  return map;
}

export function analyzeBuildLogs({ after, before }) {
  const current = scan(after);
  const findings = current.findings;
  for (const item of findings) item.status = 'current';
  const result = { after: current.summary, before: null, delta: null, findings };
  if (before == null) return result;
  const previous = scan(before);
  result.before = previous.summary;
  const unmatched = new Map(previous.findings.map(item => [identity(item, true), item]));
  function pair(item, old) {
    item.status = 'repeated';
    item.previous = { line: old.line, column: old.column, logLine: old.logLine, occurrences: old.occurrences };
    unmatched.delete(identity(old, true));
  }
  for (const item of findings) {
    const old = unmatched.get(identity(item, true));
    if (old) pair(item, old);
    else item.status = 'new';
  }
  const old = unmatchedByMessage(unmatched.values());
  for (const [key, item] of unmatchedByMessage(findings.filter(f => f.status === 'new')))
    if (item && old.get(key)) pair(item, old.get(key));
  const repeated = findings.filter(item => item.status === 'repeated').length;
  result.delta = { new: findings.length - repeated, repeated, missing: unmatched.size };
  for (const item of unmatched.values()) findings.push({ ...item, status: 'missing' });
  return result;
}

// Never try to scrub secrets out of arbitrary diagnostic strings. Only emit
// numeric evidence, local file aliases, fixed classifications and guide text.
export function redactedBuildReport({ after, before, delta, findings }, example = false) {
  const ids = new Map();
  return {
    schema: 'qnx-hub.build-log.v1',
    input: example ? 'authored-example' : 'supplied-logs',
    buildOutcome: 'unknown',
    after, before, delta,
    findings: findings.map(({ status, stage, severity, code, file, line, column, logLine, occurrences, previous }) => {
      if (file && !ids.has(file)) ids.set(file, 'file-' + (ids.size + 1));
      return {
        status, stage, severity, code, file: ids.get(file) || null, line, column, logLine,
        occurrences, previous: previous ?? null, ...buildGuide(code),
      };
    }),
  };
}
