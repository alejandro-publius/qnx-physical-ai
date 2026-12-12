import assert from 'node:assert/strict';
import test from 'node:test';
import { validateRecipe } from '../lib/registry.mjs';
import { acceptsAuditPath, auditProject, compareAudits, AUDIT_LIMITS } from '../web/audit.mjs';

const src = (text, path = 'src/main.cpp') => ({ path, text });
const cmake = text => src(text, 'CMakeLists.txt');
const deps = report => report.dependencies.map(d => [d.name, d.version, d.line]);
const labels = report => report.findings.map(f => f.label);

test('one report covers multiple translation units, independent probe recommendations and guarded code', () => {
  const project = [
    src('#ifdef __QNX__\r\n#include <sys/neutrino.h>\r\nMsgSend(0);\r\n#endif'),
    src('clock_gettime(0);\npipe(0);', 'lib/clock.c'),
    src('#include <sys/eventfd.h>', 'include/driver.h'),
    src('MsgReceivePulse(0);', 'third_party/ignored.c'),
    src('not in scope', 'main.rs'),
  ];
  const report = auditProject(project);
  assert.deepEqual(report, auditProject([...project].reverse()));
  assert.equal(report.evidence, 'static');
  assert.equal(report.compatibility, 'unknown');
  assert.equal(report.summary.sourceFiles, 3);
  assert.deepEqual(labels(report), ['sys/eventfd.h', '__QNX__ target check', 'sys/neutrino.h']);
  assert.deepEqual(report.findings.map(f => f.conditional), [false, false, true]);
  assert.deepEqual(report.probes.at(-1), { api: 'MsgSend', path: 'src/main.cpp', line: 3, step: 'ipc', conditional: true });
  assert.deepEqual(validateRecipe(report.recipe).steps, ['clock', 'pipe', 'ipc']);
  assert.doesNotMatch(JSON.stringify(report.recipe), /src\/|clock\.c/);
  assert.equal(auditProject([src('#include "sys/neutrino.h"')]).recipe, null);
  assert.equal(auditProject([]).compatibility, 'unknown');
});

test('comments, inactive code, prototypes, members and directives are not calls', () => {
  const file = src([
    '// inotify_init();',
    '/*',
    '#include <sys/signalfd.h>',
    '*/',
    'auto s = R"abc(',
    'epoll_wait(); pipe();',
    '#include "sys/inotify.h"',
    ')abc";',
    'const char *t = "SECRET_TAG prctl();";',
    '#define EXAMPLE \\',
    'epoll_ctl();',
    'extern int epoll_wait(int); obj.epoll_wait(); obj->epoll_wait(); ns::epoll_wait();',
    '#if 0',
    '#ifdef __QNXNTO__',
    'MsgSend(0);',
    '#include <sys/epoll.h>',
    '#endif',
    '#elif defined(OTHER)',
    '#include /* note */ "sys/timerfd.h"',
    'return timerfd_create',
    '  (0, 0);',
    '#endif',
    '#if 1',
    '/* selected */',
    '#else',
    'pipe(0);',
    '#endif',
  ].join('\n'));
  const report = auditProject([file]);
  assert.deepEqual(labels(report), ['sys/timerfd.h', 'timerfd_create()']);
  assert.deepEqual(report.findings.map(f => [f.priority, f.line]), [['verify', 19], ['verify', 20]]);
  assert.equal(report.recipe, null);
  assert.doesNotMatch(JSON.stringify(report), /SECRET_TAG|OTHER|EXAMPLE/);
});

test('cross-build review points have precise evidence and no snippets', () => {
  const report = auditProject([cmake([
    '# find_package(Decoy 1.0)',
    '#[=[ find_package(AlsoDecoy 0.1) ]=]',
    'message("find_package(StillDecoy)")',
    'set(CMAKE_SYSTEM_NAME Linux)',
    'set(CMAKE_C_COMPILER /usr/bin/gcc)',
    'add_compile_options(',
    '  -march=native)',
    'target_include_directories(exe PUBLIC /usr/local/include)',
    'try_run(ONE TWO ${PATH} test.c)',
    'find_package(OpenSSL',
    '  3.0 EXACT REQUIRED)',
    'find_package(${VARIABLE} CONFIG)',
    'if(USE_PKG)',
    'pkg_check_modules(MYLIB REQUIRED IMPORTED_TARGET',
    '  libcurl>=8.0 "libevent >= 2.0" zlib)',
    'endif()',
  ].join('\r\n'))]);
  assert.deepEqual(report.findings.slice(0, 5).map(f => [f.rule, f.line]), [
    ['linux-target', 4], ['compiler', 5], ['native-cpu', 7], ['host-path', 8], ['configure-run', 9],
  ]);
  assert.deepEqual(deps(report), [['OpenSSL', '3.0 EXACT', 10], ['libcurl', '>=8.0', 15], ['libevent', '>=2.0', 15], ['zlib', null, 15]]);
  assert.equal(report.dependencies.at(-1).conditional, true);
  assert.ok(report.findings.every(f => f.action && f.detail));
  assert.doesNotMatch(JSON.stringify(report), /Decoy|VARIABLE|MYLIB|USE_PKG|test\.c/);
});

test('Make, Meson, Conan and vcpkg report requests only', () => {
  const report = auditProject([
    src([
      'CC ?= gcc',
      'CFLAGS := -I/usr/include \\',
      ' -mtune=native',
      'LIBS = $(shell pkg-config --libs "libcurl >= 7.8" zlib)',
    ].join('\n'), 'Makefile'),
    src("[requires]\nfmt/10.2.1\n[generators]\nignore/0", 'conanfile.txt'),
    src("foo = dependency('libpng', version: '>= 1.4') # dependency('fake')", 'meson.build'),
    src('{"name":"example","dependencies":[\n"openssl",\n{"name":"curl","version>=":"8.0","features":["ssl","http"]},\n"libjpeg"]}', 'vcpkg.json'),
  ]);
  assert.deepEqual(deps(report), [
    ['libcurl', '>=7.8', 4], ['zlib', null, 4], ['fmt', '10.2.1', 2], ['libpng', '>=1.4', 1],
    ['openssl', null, 2], ['curl', '>=8.0', 3], ['libjpeg', null, 4],
  ]);
  assert.equal(report.summary.buildFiles, 4);
  assert.equal(report.summary.review, 3);
});

test('diff is insensitive to file order and line movement and isolates constraint changes', () => {
  const before = auditProject([src('epoll_wait();'), cmake('find_package(OpenSSL 1.1)\nfind_package(CURL)')]);
  const after = auditProject([cmake('find_package(ZLIB)\nfind_package(OpenSSL 3.0)'), src('\n\nepoll_wait();\nprctl();')]);
  const diff = compareAudits(before, after);
  assert.equal(diff.retained, 2);
  assert.equal(diff.incomplete, false);
  assert.deepEqual(diff.added.map(f => f.label), ['prctl()', 'ZLIB']);
  assert.deepEqual(diff.removed.map(f => f.label), ['CURL']);
  assert.deepEqual(diff.dependencies.changed, [{ before: before.dependencies[0], after: after.dependencies[1] }]);
  assert.deepEqual(diff.dependencies.added, [after.dependencies[0]]);
  assert.deepEqual(diff.dependencies.removed, [before.dependencies[1]]);
  assert.deepEqual(compareAudits(before, after), diff);
  const guarded = auditProject([src('#ifdef __linux__\nepoll_wait();\n#endif')]);
  assert.equal(compareAudits(before, guarded).added[0].conditional, true);
});

test('pair exact requirements before comparing leftovers, avoiding ambiguous version pairings', () => {
  const versions = list => auditProject([cmake(list.map(v => 'find_package(Foo ' + v + ')').join('\n'))]);
  const before = versions([1, 2, 3]);
  const after = versions([2, 4, 3]);
  const { changed } = compareAudits(before, after).dependencies;
  assert.deepEqual(changed.map(d => [d.before.version, d.after.version]), [['1', '4']]);
  assert.equal(compareAudits(before, versions([2, 4, 5])).dependencies.changed.length, 0);
});

test('reports disclose incomplete comparisons, limits and invalid paths', () => {
  for (const path of ['.git/main.c', 'build/a.h', 'vendor/a.cpp', 'cmake-build-debug/out.c', 'dist/test.c', 'notes.md']) {
    assert.equal(acceptsAuditPath(path), false);
  }
  for (const path of ['../main.c', '/main.c', 'a/../b.c', 'D:\\main.c', 'a/\nf.c', 'x\u202E.c']) {
    assert.throws(() => auditProject([src('', path)]), /relative/);
  }
  assert.throws(() => auditProject([src(''), src('', 'src\\main.cpp')]), /Duplicate/);
  assert.throws(() => auditProject([src('a\0b')]), /NUL/);
  assert.throws(() => auditProject(Array(501).fill(src(''))), /500/);
  assert.throws(() => auditProject([src('é'.repeat(AUDIT_LIMITS.fileBytes / 2 + 1))]), /1 MiB/);
  assert.throws(() => auditProject(Array.from({ length: 9 }, (_, i) => src(' '.repeat(AUDIT_LIMITS.fileBytes), i + '.c'))), /8 MiB/);
  const invalid = auditProject([src('{', 'vcpkg.json')]);
  assert.equal(invalid.summary.skipped, 1);
  const large = auditProject([cmake('find_package(SSL)\n'.repeat(501))]);
  assert.equal(large.summary.truncated, true);
  assert.equal(large.dependencies.length, 500);
  assert.ok(compareAudits(invalid, large).incomplete);
  assert.ok(compareAudits(auditProject([]), auditProject([])).incomplete);
});

test('private Linux header names stay local and global calls remain distinguishable from methods', () => {
  const report = auditProject([src([
    '#include <linux/private_bridge.h>',
    '#include <linux/input.h>',
    'return ::epoll_wait(0,0,0,0);',
    'bridge::epoll_ctl(0,0,0,0);',
  ].join('\n'))]);
  assert.deepEqual(labels(report), ['Linux kernel header', 'linux/input.h', 'epoll_wait()']);
  assert.doesNotMatch(JSON.stringify(report), /private_bridge/);
});

test('sampled probe sites favor distinct files and expose complete per-family file counts', () => {
  const report = auditProject(Array.from({ length: 12 }, (_, i) => src('pipe(0);'.repeat(7), i + '.c')));
  assert.equal(report.summary.probeFiles, 12);
  assert.deepEqual(report.summary.probeFilesByStep, { pipe: 12 });
  assert.equal(report.probes.length, 10);
  assert.equal(new Set(report.probes.map(p => p.path)).size, 10);
});
