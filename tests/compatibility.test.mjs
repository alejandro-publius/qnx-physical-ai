import assert from "node:assert/strict";
import test from "node:test";
import { inspectCompatibility, matchSources, SOURCE_LIMITS } from "../web/match.mjs";

const file = (text, path = "consumer.c") => ({ text, path });
const positions = files => inspectCompatibility(files).map(({ path, line, kind }) => [path, line, kind]);

test("an OS-specific banner earns a review hint without fabricating API coverage", () => {
  const files = [file([
    "#include <stdio.h>",
    "#include <string.h>",
    "#ifdef __QNXNTO__",
    '#define OS_NAME "qnx"',
    "#else",
    '#define OS_NAME "host"',
    "#endif",
  ].join("\n"))];
  const [hint] = inspectCompatibility(files);
  assert.deepEqual(positions(files), [["consumer.c", 3, "qnx-conditional"]]);
  assert.match(hint.label, /__QNXNTO__/);
  assert.match(hint.detail, /deprecated/);
  assert.deepEqual(matchSources(files, [{ id: "channel", steps: ["ipc"] }]),
    { files: 1, hits: [], matches: [] });
});

test("review hints use the directive's first physical line and deduplicate per file", () => {
  const files = [file([
    "   #if defined(OTHER) || \\",
    "   defined(__QNX__) && __QNX__ >= 800",
    '#include /* native */ "sys/neutrino.h"',
    "# include <sys/neutrino.h> // same header",
    "#elif !defined(__QNXNTO__)",
    "#include <sys/epoll.h> /* check target */",
    "#endif",
  ].join("\r\n")), file("#ifndef __QNX__\r# include \"sys/epoll.h\"\r#endif", "bridge.cpp")];
  assert.deepEqual(positions(files), [
    ["consumer.c", 1, "qnx-conditional"],
    ["consumer.c", 3, "qnx-header"],
    ["consumer.c", 5, "qnx-conditional"],
    ["consumer.c", 6, "linux-header"],
    ["bridge.cpp", 1, "qnx-conditional"],
    ["bridge.cpp", 2, "linux-header"],
  ]);
  assert.deepEqual(inspectCompatibility(files).map(h => h.label), [
    "__QNX__ target check", "sys/neutrino.h", "__QNXNTO__ target check",
    "sys/epoll.h", "__QNX__ target check", "sys/epoll.h",
  ]);
});

test("Raspberry Pi includes suggest hardware checks without adding any probe hits", () => {
  const headers = ["rpi_gpio.h", "rpi_i2c.h", "rpi_spi.h", "rpi_ws281x.h"];
  const files = [
    file(headers.map(name => "#include <" + name + ">").join("\n"), "system.c"),
    file(headers.map(name => '#include "' + name + '"').join("\n"), "local.c"),
  ];
  const hints = inspectCompatibility(files);
  assert.deepEqual(hints.map(h => h.label), [...headers, ...headers]);
  for (const hint of hints) {
    assert.equal(hint.kind, "hardware-header");
    assert.match(hint.detail, /trace|virtual/);
    assert.match(hint.detail, /board/);
    assert.equal(hint.line, headers.indexOf(hint.label) + 1);
  }
  assert.deepEqual(matchSources(files, [{ id: "gpio", steps: ["ipc"] }]),
    { files: 2, hits: [], matches: [] });
});

test("comments, strings, continued macros and similar identifiers give no target evidence", () => {
  const text = [
    "// #include <sys/neutrino.h> \\",
    "#if __QNXNTO__",
    "/*",
    "#ifdef __QNX__",
    "*/",
    'auto help = R"txt(Review this snippet',
    '#include "sys/eventfd.h"',
    '#if defined(__QNX__)',
    ')txt";',
    'const char *s = "#if __QNXNTO__";',
    "#define EXAMPLE \\",
    "  #include <sys/inotify.h>",
    "#define __QNX__ 800",
    "#if defined(__QNX__WRAPPER) || defined(OTHER__QNXNTO__)",
    '#if __has_include("__QNXNTO__.h")',
    "#if __linux__ /* && __QNX__ */",
    "#include <sys/neutrino.hpp>",
    '#include "private/sys/neutrino.h"',
    "#include <sys/mman.h>",
    '#include "private/rpi_gpio.h"',
    "#include <rpi_spi.hpp>",
    "// #include <rpi_i2c.h>",
    'const char *doc = "rpi_ws281x.h";',
    "int main(void) { return 0; }",
  ].join("\n");
  assert.deepEqual(inspectCompatibility([file(text)]), []);
});

test("unresolved branches are hints only and findings disclose no source excerpts", () => {
  const hints = inspectCompatibility([file(
    '#if defined(SECRET_DRIVER)\n#include <sys/timerfd.h>\n#include "secret_internal.h"\n#endif',
  )]);
  assert.equal(hints.length, 1);
  assert.equal(hints[0].kind, "linux-header");
  assert.match(hints[0].detail, /whether/);
  assert.doesNotMatch(JSON.stringify(hints), /secret/i);
});

test("input limits apply even after the output cap, with independent state across files", () => {
  assert.deepEqual(inspectCompatibility([]), []);
  const files = Array.from({ length: SOURCE_LIMITS.files },
    (_, i) => file("#include <sys/dispatch.h>", i + ".c"));
  const hints = inspectCompatibility(files);
  assert.equal(hints.length, SOURCE_LIMITS.compatibilityHints);
  assert.equal(hints.at(-1).path, (hints.length - 1) + ".c");
  assert.throws(() => inspectCompatibility([...files, file("")]), /at most/);
  files[files.length - 1] = file("\0");
  assert.throws(() => inspectCompatibility(files), /NUL/);
  assert.throws(() => inspectCompatibility([file("a".repeat(SOURCE_LIMITS.fileBytes + 1))]), /1 MiB/);
});
