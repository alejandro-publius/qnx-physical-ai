import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  analyzeBuildLogs, buildGuide, redactedBuildReport, BUILD_EXAMPLE, BUILD_LOG_BYTES,
} from '../web/build-log.mjs';

const script = fileURLToPath(new URL('../scripts/build-log.mjs', import.meta.url));
const cli = (args, input = '') => spawnSync(process.execPath, [script, ...args],
  { encoding: 'utf8', input, timeout: 10000 });
const parse = after => analyzeBuildLogs({ after });

test('authored pair separates repeated, new and missing diagnostics and folds duplicate linker lines', () => {
  const report = analyzeBuildLogs(BUILD_EXAMPLE);
  assert.deepEqual(report.delta, { new: 1, repeated: 1, missing: 1 });
  assert.deepEqual(report.after, { lines: 8, errors: 1, warnings: 1, duplicates: 1, skipped: 0 });
  const [moved, link, earlier] = report.findings;
  assert.equal(moved.line, 19);
  assert.equal(moved.previous.line, 17);
  assert.equal(moved.status, 'repeated');
  assert.equal(link.status, 'new');
  assert.equal(link.code, 'socket');
  assert.match(buildGuide(link.code).check, /-lsocket/);
  assert.equal(link.occurrences, 2);
  assert.equal(link.file, 'src/events.c');
  assert.equal(link.line, 42);
  assert.equal(link.logLine, 5);
  assert.equal(earlier.status, 'missing');
  assert.equal(earlier.code, 'epoll');
  assert.equal(redactedBuildReport(report, true).buildOutcome, 'unknown');
});

test('matches exact locations first and declines to pair ambiguous moves', () => {
  const at = n => 'src/x.c:' + n + ':4: error: missing semicolon';
  const report = analyzeBuildLogs({
    before: [1, 2, 3].map(at).join('\n'), after: [1, 4, 5].map(at).join('\n'),
  });
  assert.deepEqual(report.delta, { new: 2, repeated: 1, missing: 2 });
  assert.deepEqual(analyzeBuildLogs({ before: at(1), after: 'build stopped early' }).delta,
    { new: 0, repeated: 0, missing: 1 });
  assert.equal(parse('build succeeded').after.errors, 0);
  assert.equal(redactedBuildReport(parse('build succeeded')).buildOutcome, 'unknown');
  assert.deepEqual(analyzeBuildLogs({ before: at(1), after: at(1).replace('error', 'warning') }).delta,
    { new: 1, repeated: 0, missing: 1 });
});

test('QNX drivers, CMake, colored diagnostics and Windows source locations', () => {
  const report = parse([
    'qcc: command not found',
    '/opt/qnx/usr/bin/cc: unknown target gcc_ntoarmv7',
    'cc: unknown option: --bad',
    'qcc: error: license check failed',
    '[cmake] CMake Error at C:\\my project\\CMakeLists.txt:17 (project):',
    '[cmake]   The C compiler could not be located.',
    '[build] C:\\my project\\src\\api.c:4:3: \x1b[31mfatal error:\x1b[0m \'sys/neutrino.h\' file not found',
    '     4 | #include <sys/neutrino.h>',
    '       | ^',
    'src/other.c:8:2: warning: unused variable \'rate\'',
    'src/other.c:12:2: note: first declared here',
    '1 warning generated.',
  ].join('\r\n'));
  assert.deepEqual(report.findings.map(f => f.code),
    ['environment', 'variant', 'option', 'license', 'configure', 'neutrino', 'unused']);
  assert.equal(report.findings[4].file, 'C:/my project/CMakeLists.txt');
  assert.equal(report.findings[4].line, 17);
  assert.equal(report.findings[4].message, 'The C compiler could not be located.');
  assert.equal(report.findings[5].file, 'C:/my project/src/api.c');
  assert.equal(report.findings[5].column, 3);
  assert.equal(report.findings[5].logLine, 7);
  assert.equal(report.after.warnings, 1);
  assert.equal(report.after.errors, 6);
  assert.equal(report.delta, null);
  assert.ok(report.findings.every(f => ['www.qnx.com', 'cmake.org'].includes(new URL(buildGuide(f.code).url).hostname)));
});

test('GNU, LLVM and Darwin linker output keeps underlying causes ahead of generic exits', () => {
  const diagnostics = parse([
    '/usr/bin/ld: main.o: in function \'main\':',
    'main.c:(.text+0x20): undefined reference to \'work\'',
    'ld.lld: error: undefined symbol: target_data',
    'ntox86_64-ld: cannot find -lparser: No such file or directory',
    '/usr/bin/ld: libx.a: error adding symbols: file in wrong format',
    'ld: duplicate symbol: config',
    'Undefined symbols for architecture arm64:',
    '  "_foo", referenced from:',
    '     _main in main.o',
    'ld: symbol(s) not found for architecture arm64',
    'clang: error: linker command failed with exit code 1 (use -v to see invocation)',
  ].join('\n'));
  assert.deepEqual(diagnostics.findings.map(f => f.code),
    ['symbol', 'symbol', 'library', 'architecture', 'duplicate', 'symbol']);
  assert.equal(diagnostics.findings[0].file, 'main.c');
  assert.equal(parse('collect2: error: ld returned 1 exit status').findings[0].code, 'link');
});

test('JSON exports only classification, aliases and numeric evidence, including old locations', () => {
  const message = '/Users/secret/path/main.c:4:7: error: username=secret https://secret/<x>';
  const report = analyzeBuildLogs({
    before: message, after: [message, message.replace('/path/', '/other/'), '    4 | source_secret();'].join('\n'),
  });
  const data = redactedBuildReport(report);
  assert.doesNotMatch(JSON.stringify(data), /secret|main\.c|\/Users|username|<x>/);
  assert.deepEqual(data.findings.map(f => f.file), ['file-1', 'file-2']);
  assert.equal(data.findings[0].previous.line, 4);
  assert.equal(data.findings[1].logLine, 2);
  assert.equal(report.findings[0].message.includes('secret'), true);
});

test('rejects binary, empty, oversized or excessive diagnostics and discloses skipped lines', () => {
  for (const input of ['\0abc', '\uFFFD', '', '  \n ', 'x'.repeat(BUILD_LOG_BYTES + 1), 'x\n'.repeat(100001)])
    assert.throws(() => parse(input));
  assert.throws(() => parse(Array.from({ length: 2001 }, (_, n) => 'error: ' + n).join('\n')), /2,000/);
  assert.equal(parse('x'.repeat(8193) + '\ncc: unknown target abc').after.skipped, 1);
});

test('CLI supports stdin and deterministic redacted comparisons, rejects invalid options and invalid UTF-8', () => {
  const after = 'src/private.c:2:4: error: private text';
  assert.deepEqual(JSON.parse(cli(['-', '--json'], after).stdout), redactedBuildReport(parse(after)));
  assert.match(cli(['-'], after).stdout, /src\/private.c:2:4/);
  assert.match(cli(['--example']).stdout, /1 new · 1 repeated · 1 no longer seen/);
  assert.deepEqual(JSON.parse(cli(['--example', '--json']).stdout),
    redactedBuildReport(analyzeBuildLogs(BUILD_EXAMPLE), true));
  assert.equal(cli(['-','-']).status, 2);
  assert.equal(cli(['--unknown']).status, 2);
  assert.equal(cli(['-'], Buffer.from([0xff])).status, 2);
  assert.equal(cli([fileURLToPath(new URL('.', import.meta.url))]).status, 2);
});

test('real host C failures carry file and line numbers through the parser', t => {
  // Static test inputs only. No log text is ever passed to a compiler.
  function compile(source) {
    return spawnSync('cc', ['-x', 'c', '-std=c11', '-fsyntax-only', '-'], {
      input: source, encoding: 'utf8', timeout: 10000, env: { ...process.env, LC_ALL: 'C' },
    });
  }
  const header = compile('#include "qnx_hub_no_such_header_54896.h"\n');
  if (header.error?.code === 'ENOENT') return t.skip('No C compiler on this host.');
  assert.equal(header.error, undefined);
  assert.notEqual(header.status, 0);
  const declaration = compile('int main(void) {\n return qnx_hub_undeclared;\n}\n');
  assert.notEqual(declaration.status, 0);
  const { findings, delta } = analyzeBuildLogs({ before: header.stderr, after: declaration.stderr });
  assert.deepEqual(delta, { new: 1, repeated: 0, missing: 1 });
  assert.equal(findings[0].code, 'declaration');
  assert.equal(findings[0].file, '<stdin>');
  assert.equal(findings[0].line, 2);
  assert.equal(findings[1].code, 'header');
  assert.equal(findings[1].line, 1);
});
