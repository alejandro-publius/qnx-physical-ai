// No filesystem, network or build execution. Only selected tokens leave the scanner.
import { composeMatch, inspectCompatibility, matchSources, SOURCE_LIMITS } from './match.mjs';

export const AUDIT_LIMITS = Object.freeze({
  files: 500, fileBytes: SOURCE_LIMITS.fileBytes, totalBytes: 8 * 1024 * 1024,
  pathLength: SOURCE_LIMITS.pathLength, findings: 1000, dependencies: 500, probesPerStep: 10,
});

const excluded = /^(?:build|out|dist|target|node_modules|vendor|third[_-]party|cmake-build-.*|CMakeFiles)$/i;
const source = /\.(?:c|cc|cpp|cxx|c\+\+|h|hh|hpp|hxx|h\+\+|inl|ipp|tpp)$/i;
const make = /^(?:(?:gnu|bsd)?makefile(?:\..+)?|.+\.mk)$/i;
const cmake = /^(?:CMakeLists\.txt|.+\.cmake)$/i;
const manifest = /^(?:meson\.build|conanfile\.txt|vcpkg\.json)$/i;
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const position = (a, b) => order(a.path, b.path) || a.line - b.line;
const rank = { review: 0, verify: 1, info: 2 };

export function validAuditPath(path) {
  return typeof path === 'string' && path.length <= AUDIT_LIMITS.pathLength &&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(path) && !/^[a-z]:/i.test(path) &&
    path.split(/[/\\]/).every(part => part.trim() && part !== '.' && part !== '..');
}

export function ignoredAuditDirectory(name) {
  return name.startsWith('.') || excluded.test(name);
}

export function acceptsAuditPath(path) {
  if (!validAuditPath(path)) return false;
  const parts = path.split(/[/\\]/), name = parts.pop();
  return !name.startsWith('.') && !parts.some(ignoredAuditDirectory) &&
    (source.test(name) || make.test(name) || cmake.test(name) || manifest.test(name));
}

const calls = new Map();
function register(names, detail, action) {
  for (const name of names.split(' ')) calls.set(name, { detail, action });
}
register('epoll_create epoll_create1 epoll_ctl epoll_wait epoll_pwait epoll_pwait2 eventfd eventfd_read eventfd_write signalfd timerfd_create timerfd_settime timerfd_gettime',
  'This call uses a platform-specific event or readiness interface.',
  'Compile and link a small client against the target libraries. Test wakeups, timeouts and descriptor closure on QNX.');
register('inotify_init inotify_init1 inotify_add_watch inotify_rm_watch fanotify_init fanotify_mark',
  'The file watcher may depend on Linux event semantics.',
  'Check which backend the target build selects. Exercise rename, removal and queue overflow on the target filesystem.');
register('sched_setaffinity sched_getaffinity pthread_setaffinity_np pthread_getaffinity_np pthread_setname_np pthread_getname_np',
  'Thread extensions can differ in signature and behavior across platforms.',
  'Compare the declaration in the target headers, then read back the requested thread setting in a target test.');
register('memfd_create sendfile splice vmsplice tee copy_file_range',
  'This data transfer path needs a target-specific interface check.',
  'Check the target prototype and flags. Test short transfers, file offsets and cleanup on the target.');
register('gettid syscall prctl clone unshare setns pidfd_open',
  'The process or thread API may rely on kernel-specific behavior.',
  'Inspect the preprocessed target branch and check the expected return values and errors on QNX.');

const headerActions = {
  'qnx-conditional': 'Compare the preprocessed host and QNX files. Build both branches with the intended SDK flags.',
  'qnx-header': 'Compile the translation unit with the target include paths and link the selected backend.',
  'hardware-header': 'Compare the simulated trace with a capture on the intended board.',
  'linux-header': 'Inspect the QNX preprocessor output. If active, compile a minimal include test with the project toolchain.',
};

// Preserve physical line breaks. Quoted header names are needed by inspectCompatibility,
// but literal contents must not turn into calls or conditional directives.
const trivia = /\/\/(?:\\\n|[^\n])*|\/\*[\s\S]*?(?:\*\/|$)|(?:u8?|U|L)?R"([^\s()\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\[\s\S]|[^"\\\n])*"?|(?<=\d)'(?=\d)|'(?:\\[\s\S]|[^'\\\n])*'?/g;
function mask(token) {
  if (/^"[a-zA-Z0-9_./-]+\.h"$/.test(token)) return token;
  return token.replace(/[^\n]+/g, token.startsWith('/') ? ' ' : '@');
}

// Track syntactic guards only. Drop literal #if 0 and the alternatives after a
// literal #if 1, including nested blocks. Leave unknown conditions unresolved.
function inspectSource(file, out) {
  const lines = file.text.replace(trivia, mask).split('\n');
  const guarded = new Uint8Array(lines.length + 1);
  const stack = [];
  let disabled = false;
  for (let i = 0; i < lines.length; i++) {
    guarded[i + 1] = stack.length > 0;
    if (!/^\s*#/.test(lines[i])) {
      lines[i] = disabled ? '' : lines[i].replace(/"[a-zA-Z0-9_./-]+\.h"/g, '@');
      continue;
    }
    const start = i;
    while (lines[i].endsWith('\\') && i + 1 < lines.length) i++;
    const cmd = lines.slice(start, i + 1).join('\n').replace(/\\\n/g, '').trim();
    const [, kind, expr] = /^#\s*(\w+)\b\s*(.*)/.exec(cmd) ?? [];
    const previous = stack.at(-1);
    let omit = disabled;
    if (kind === 'if' || kind === 'ifdef' || kind === 'ifndef') {
      stack.push({ parent: disabled, taken: kind === 'if' && expr === '1' });
      disabled ||= kind === 'if' && expr === '0';
    } else if (previous && (kind === 'else' || kind === 'elif')) {
      omit = previous.parent || previous.taken;
      disabled = omit || (kind === 'elif' && expr === '0');
      previous.taken ||= kind === 'else' || expr === '1';
    } else if (previous && kind === 'endif') {
      disabled = stack.pop().parent;
    }
    if (omit) lines.fill('', start, i + 1);
    // Other Linux UAPI headers may have project-specific names. Report the
    // namespace only. Leave known headers to the shared directive matcher.
    else if (kind === 'include' && /^(?:<linux\/[\w./-]+\.h>|"linux\/[\w./-]+\.h")$/.test(expr) &&
      !/linux\/(input|i2c-dev|videodev2)\.h/.test(expr)) {
      out.find('linux-header', 'source', 'review', start + 1, 'Linux kernel header',
        'A header under linux/ may rely on kernel-specific types or constants.',
        headerActions['linux-header'], !!guarded[start + 1]);
    }
  }
  const input = [{ path: file.path, text: lines.join('\n') }];
  const hints = inspectCompatibility(input);
  if (hints.length === SOURCE_LIMITS.compatibilityHints) out.truncated = true;
  for (const { kind, label, detail, line } of hints) {
    const conditional = !!guarded[line];
    const linux = kind === 'linux-header';
    const priority = linux && !conditional ? 'review'
      : linux || kind === 'hardware-header' || label.startsWith('__QNXNTO__') ? 'verify' : 'info';
    out.find(kind, linux ? 'source' : 'target', priority, line, label, detail, headerActions[kind], conditional);
  }
  for (const hit of matchSources(input, []).hits) out.probe({ ...hit, conditional: !!guarded[hit.line] });

  // Ignore directives, prototypes, object methods and namespace-qualified wrappers.
  const code = input[0].text.replace(/^[^\S\n]*#(?:\\\n|[^\n])*/gm, s => s.replace(/[^\n]+/g, ''));
  let line = 1, cursor = 0, previous = '', candidate, globalPrefix = false;
  for (const { 0: token, index } of code.matchAll(/[\p{ID_Continue}$]+|::|->|\S/gu)) {
    while (cursor < index) if (code[cursor++] === '\n') line++;
    if (token === '(' && candidate) {
      const { name, at } = candidate;
      const { detail, action } = calls.get(name);
      out.find('platform-call', 'source', guarded[at] ? 'verify' : 'review',
        at, name + '()', detail, action, !!guarded[at]);
    }
    const direct = globalPrefix || !/^(?:[\p{ID_Continue}$]+|\.|->|::)$/u.test(previous) ||
      /^(?:return|co_return|co_await|else|do|throw)$/.test(previous);
    candidate = direct && calls.has(token) ? { name: token, at: line } : null;
    globalPrefix = direct && token === '::';
    previous = token;
  }
}

const namePattern = /^[a-zA-Z0-9_][a-zA-Z0-9_.+-]{0,95}$/;
const constraint = /^(?:[><=~^!]{1,2})?[0-9][a-zA-Z0-9_.+*#~<>=|-]{0,78}(?: EXACT)?$/;
const modulePattern = /^([a-zA-Z0-9_][a-zA-Z0-9_.+-]{0,95})(?:\s*([>=<]{1,2})\s*([0-9][a-zA-Z0-9_.+-]{0,78}))?$/;
const unquote = s => s.replace(/^(?:"([^"]*)"|'([^']*)')$/, (_, a, b) => a ?? b);

function flags(value, line, out, conditional) {
  if (/(?:^|[\s;"])-(?:march|mcpu|mtune)=native(?=$|[\s;"])/.test(value)) {
    out.find('native-cpu', 'build', 'review', line, 'Native CPU tuning',
      'A native CPU option can tie the binary to the build machine.',
      'Check the actual compiler command and choose an explicit target CPU or the toolchain default.', conditional);
  }
  if (/(?:^|[\s;"=])(?:-[IL]\s*|-isystem\s*)?\/usr\/(?:local\/)?(?:include|lib(?:32|64)?)(?:$|[/\s;"])/.test(value)) {
    out.find('host-path', 'build', 'review', line, 'Absolute include or library path',
      'An absolute path may select host headers or libraries during a cross-build.',
      'Trace include and linker search order and confirm each artifact belongs to the target sysroot.', conditional);
  }
}

function compiler(value, line, out, conditional) {
  if (/^(?:(?:\/usr)?\/bin\/)?(?:gcc|g\+\+|clang\+\+|clang|cc|c\+\+)(?:-\d+)?(?:\s|$)/.test(value)) {
    out.find('compiler', 'build', 'review', line, 'Compiler selected by name',
      'A compiler assignment may override the QNX toolchain.',
      'Check the resolved compiler, target architecture and sysroot in a verbose build.', conditional);
  }
}

// Only examine command calls, never rescan arguments as commands. Quoted
// examples and CMake bracket comments often contain complete fake commands.
function inspectCommands(file, out, isCMake) {
  const tokens = /#?\[(=*)\[[\s\S]*?(?:\]\1\]|$)|#[^\n]*|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|[^\s()#"'[,]+|\S/g;
  let cursor = 0, line = 1, depth = 0, guards = 0, last, command;
  for (const { 0: raw, index } of file.text.matchAll(tokens)) {
    while (cursor < index) if (file.text[cursor++] === '\n') line++;
    if (raw.startsWith('#')) continue;
    if (raw === '(') {
      if (depth++ === 0) command = { ...last, args: [] };
    } else if (raw === ')' && depth) {
      if (--depth === 0) {
        if (isCMake && command.name === 'endif') guards = Math.max(0, guards - 1);
        inspectCommand(command, out, isCMake, guards > 0);
        if (isCMake && command.name === 'if') guards++;
        last = null;
      }
    } else if (depth === 1 && raw !== ',') {
      command.args.push({ value: unquote(raw), line });
    } else if (!depth) {
      last = { name: raw.toLowerCase(), line };
    }
  }
}

function inspectCommand({ name, args, line }, out, isCMake, conditional) {
  const values = args.map(a => a.value);
  const [first, second, third] = values;
  if (!isCMake) {
    if (name !== 'dependency' || !first) return;
    const idx = values.indexOf('version:');
    const version = idx === -1 ? null : values[idx + 1]?.replace(/\s+/g, '');
    out.dependency(first, version, 'Meson', line);
    return;
  }
  if (name === 'find_package' && first) {
    const version = /^\d/.test(second ?? '') ? second + (third === 'EXACT' ? ' EXACT' : '') : null;
    out.dependency(first, version, 'CMake', line, conditional);
  }
  if (name === 'pkg_check_modules' || name === 'pkg_search_module') {
    for (const arg of args.slice(1)) {
      if (/^(?:REQUIRED|QUIET|NO_CMAKE_PATH|NO_CMAKE_ENVIRONMENT_PATH|IMPORTED_TARGET|GLOBAL)$/.test(arg.value)) continue;
      const match = modulePattern.exec(arg.value);
      if (match) out.dependency(match[1], match[2] ? match[2] + match[3] : null, 'pkg-config', arg.line, conditional);
    }
  }
  if (name === 'set' && first === 'CMAKE_SYSTEM_NAME' && second === 'Linux') {
    out.find('linux-target', 'build', 'review', line, 'CMake selects Linux',
      'The selected system name can activate a Linux backend.',
      'Inspect the QNX toolchain file and configure a fresh build directory. Check the selected platform in the configure log.', conditional);
  }
  if (name === 'set' && /^CMAKE_(?:C|CXX)_COMPILER$/.test(first)) compiler(second, line, out, conditional);
  if (name === 'try_run') {
    out.find('configure-run', 'build', 'verify', line, 'Configure-time execution',
      'This configure check may attempt to run a target program on the build host.',
      'Review the cross-build cache or emulator settings and confirm the result on the target.', conditional);
  }
  if (/^(?:add_compile_options|add_link_options|include_directories|link_directories|target_compile_options|target_link_options|target_include_directories|target_link_directories|target_link_libraries)$/.test(name) ||
      (name === 'set' && /^CMAKE_(?:C|CXX|EXE_LINKER|SHARED_LINKER)_FLAGS/.test(first))) {
    for (const arg of args) flags(arg.value, arg.line, out, conditional);
  }
}

function inspectMake(file, out) {
  const lines = file.text.split('\n');
  let guards = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    while (lines[i].endsWith('\\') && i + 1 < lines.length) i++;
    const entry = lines.slice(line - 1, i + 1).join('\n').replace(/\\\n/g, ' ').replace(/#.*/, '').trim();
    if (/^if(?:n?def|n?eq)\b/.test(entry)) guards++;
    if (/^endif\b/.test(entry)) guards = Math.max(0, guards - 1);
    const assign = /^(?:export\s+|override\s+)?(CC|CXX|CFLAGS|CXXFLAGS|CPPFLAGS|LDFLAGS|LDLIBS|LIBS)\s*[:+?]?=\s*(.*)$/.exec(entry);
    if (!assign) continue;
    const [, key, value] = assign;
    if (key === 'CC' || key === 'CXX') compiler(value, line, out, guards > 0);
    flags(value, line, out, guards > 0);
    for (const [, spec] of value.matchAll(/\$\(shell\s+pkg-config\s+([^()]+)\)/g)) {
      for (const token of spec.match(/'[^']*'|"[^"]*"|\S+/g) ?? []) {
        const m = modulePattern.exec(unquote(token));
        if (m && !/^\d/.test(m[1])) out.dependency(m[1], m[2] ? m[2] + m[3] : null, 'pkg-config', line, guards > 0);
      }
    }
  }
}

function inspectConan(file, out) {
  let requires = false;
  for (const [i, raw] of file.text.split('\n').entries()) {
    const line = raw.replace(/#.*/, '').trim();
    if (line.startsWith('[')) requires = line === '[requires]';
    const m = /^([\w.+-]+)\/([^@\s]+)(?:@\S+)?$/.exec(line);
    if (requires && m) out.dependency(m[1], m[2], 'Conan', i + 1);
  }
}

function inspectVcpkg(file, out) {
  let data;
  try { data = JSON.parse(file.text); } catch { return out.skip('Invalid vcpkg JSON'); }
  if (data && typeof data === 'object' && !Array.isArray(data) && !Object.hasOwn(data, 'dependencies')) return;
  if (!Array.isArray(data?.dependencies)) return out.skip('Invalid vcpkg dependency array');
  // Locate top-level dependency entries, including objects with nested feature arrays.
  let line = 1, depth = 0, inside = false, next = false, index = 0, key = false;
  for (const { 0: raw } of file.text.matchAll(/"(?:\\.|[^"\\])*"|\n|[^\s]/g)) {
    if (raw === '\n') { line++; continue; }
    if (inside && depth === 2 && next && raw !== ']') {
      const item = data.dependencies[index++];
      const name = typeof item === 'string' ? item : item?.name;
      const version = typeof item?.['version>='] === 'string' ? '>=' + item['version>='] : null;
      out.dependency(name, version, 'vcpkg', line, !!item?.platform);
      next = false;
    }
    if (depth === 1 && raw === '"dependencies"') key = true;
    if (depth === 1 && key && raw === '[') next = inside = true;
    if (raw === '[' || raw === '{') depth++;
    if (raw === ']' || raw === '}') {
      if (--depth === 1 && inside) break;
    }
    if (depth === 2 && inside && raw === ',') next = true;
    if (depth === 1 && raw === ',') key = false;
  }
}

export function auditProject(files) {
  if (!Array.isArray(files)) throw new TypeError('Expected an array of project files.');
  if (files.length > AUDIT_LIMITS.files) throw new RangeError('Select at most 500 files.');
  const summary = { files: 0, sourceFiles: 0, buildFiles: 0, bytes: 0, review: 0, verify: 0, info: 0, skipped: 0, truncated: false };
  const paths = new Set(), encoder = new TextEncoder(), selected = [];
  for (const file of files) {
    if (!validAuditPath(file?.path)) throw new Error('Expected a safe project-relative path.');
    if (!acceptsAuditPath(file.path)) continue;
    const path = file.path.replaceAll('\\', '/');
    if (paths.has(path)) throw new Error('Duplicate path. Select one project root at a time.');
    paths.add(path);
    if (typeof file.text !== 'string' || file.text.includes('\0')) throw new Error('Expected source text without binary NUL characters.');
    if (file.text.length > AUDIT_LIMITS.fileBytes) throw new RangeError('File exceeds 1 MiB.');
    const bytes = encoder.encode(file.text).length;
    if (bytes > AUDIT_LIMITS.fileBytes) throw new RangeError('File exceeds 1 MiB.');
    summary.bytes += bytes;
    if (summary.bytes > AUDIT_LIMITS.totalBytes) throw new RangeError('Project exceeds 8 MiB.');
    selected.push({ path, text: file.text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') });
  }
  summary.files = selected.length;
  const findings = [], dependencies = [], probes = [], skipped = [];
  const ids = new Set(), sample = new Map();
  summary.probeFiles = 0;
  summary.probeFilesByStep = {};
  for (const file of selected.sort(position)) {
    const { path } = file;
    const steps = new Set();
    const out = {
      truncated: false,
      skip(reason) { skipped.push({ path, reason }); },
      find(rule, category, priority, line, label, detail, action, conditional = false) {
        const id = JSON.stringify([path, rule, label, conditional]);
        if (ids.has(id)) return;
        if (findings.length >= AUDIT_LIMITS.findings) { this.truncated = true; return; }
        ids.add(id);
        if (conditional && priority === 'review') priority = 'verify';
        summary[priority]++;
        findings.push({ id, rule, category, priority, path, line, label, detail, action, conditional });
      },
      dependency(name, version, source, line, conditional = false) {
        if (typeof name !== 'string' || !namePattern.test(name)) return;
        if (dependencies.length >= AUDIT_LIMITS.dependencies) { this.truncated = true; return; }
        version = constraint.test(version) ? version : null;
        dependencies.push({ name, version, source, path, line, conditional });
        this.find('dependency', 'dependency', 'verify', line, name,
          source + ' declares a dependency. The resolved version and target binary are unknown.',
          'Inspect the resolved package path, architecture and ABI. Compile and link a small client with the QNX toolchain.', conditional);
      },
      probe(hit) {
        if (!sample.has(hit.step)) sample.set(hit.step, { first: [], extra: [] });
        const family = sample.get(hit.step);
        const examples = steps.has(hit.step) ? family.extra : family.first;
        if (examples.length < AUDIT_LIMITS.probesPerStep) examples.push(hit);
        steps.add(hit.step);
      },
    };
    const name = path.split('/').at(-1);
    if (source.test(name)) {
      summary.sourceFiles++;
      inspectSource(file, out);
      if (steps.size) summary.probeFiles++;
      for (const step of steps) summary.probeFilesByStep[step] = (summary.probeFilesByStep[step] ?? 0) + 1;
    } else {
      summary.buildFiles++;
      if (make.test(name)) inspectMake(file, out);
      else if (/^conanfile\.txt$/i.test(name)) inspectConan(file, out);
      else if (/^vcpkg\.json$/i.test(name)) inspectVcpkg(file, out);
      else inspectCommands(file, out, cmake.test(name));
    }
    summary.truncated ||= out.truncated;
  }
  // Prefer one example per file before using the remaining space for repeats.
  for (const { first, extra } of sample.values()) {
    probes.push(...first, ...extra.slice(0, AUDIT_LIMITS.probesPerStep - first.length));
  }
  probes.sort(position);
  summary.skipped = skipped.length;
  findings.sort((a, b) => rank[a.priority] - rank[b.priority] || position(a, b) || order(a.id, b.id));
  return {
    schema: 'qnx-hub.audit.v1', target: 'QNX 8.0', evidence: 'static', compatibility: 'unknown',
    summary, findings, dependencies, probes, recipe: probes.length ? composeMatch({ hits: probes }) : null, skipped,
  };
}

// Treat declarations as a multiset. Match exact constraints first, then pair
// a change only if both sides have one unmatched declaration for that key.
function compareDependencies(before, after) {
  const groups = new Map();
  for (const [side, declarations] of [['before', before], ['after', after]]) {
    for (const dep of declarations) {
      const key = JSON.stringify([dep.path, dep.source, dep.name]);
      if (!groups.has(key)) groups.set(key, { before: [], after: [] });
      groups.get(key)[side].push(dep);
    }
  }
  const result = { added: [], removed: [], changed: [] };
  for (const group of groups.values()) {
    const added = [];
    for (const dep of group.after) {
      const i = group.before.findIndex(old => old.version === dep.version);
      if (i >= 0) group.before.splice(i, 1);
      else added.push(dep);
    }
    if (group.before.length === 1 && added.length === 1) {
      result.changed.push({ before: group.before[0], after: added[0] });
    } else {
      result.removed.push(...group.before);
      result.added.push(...added);
    }
  }
  return result;
}

export function compareAudits(before, after) {
  for (const report of [before, after]) {
    if (report?.schema !== 'qnx-hub.audit.v1') throw new Error('Expected a QNX Hub audit report.');
  }
  const prev = new Set(before.findings.map(item => item.id)), next = new Set(after.findings.map(item => item.id));
  const added = after.findings.filter(item => !prev.has(item.id));
  return {
    schema: 'qnx-hub.audit-diff.v1', added, removed: before.findings.filter(item => !next.has(item.id)),
    retained: after.findings.length - added.length,
    dependencies: compareDependencies(before.dependencies, after.dependencies),
    incomplete: [before, after].some(({ summary }) => !summary.files || summary.truncated || summary.skipped > 0),
  };
}
