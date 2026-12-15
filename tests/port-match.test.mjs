import assert from "node:assert/strict";
import test from "node:test";
import { matchPorts, PORT_LIMITS } from "../web/port-match.mjs";

const file = (path, ...lines) => ({ path, text: lines.join("\r\n") });
const scan = (...files) => matchPorts(files).map(({ id, line, token }) => [id, line, token]);

test("physical lines and first evidence per port follow input order", () => {
  const first = file("src/sensor.cc", "/*", "#include <sqlite3.h>", "*/",
    ' # include /* comment */ "vendor/zlib.h"', "#include <curl/curl.h> // client");
  const second = file("test\\io.hpp", "#include <zlib.h>", '#include "libpng16/png.h"');
  assert.deepEqual(matchPorts([first, second, file("Makefile", "LIBS+=-lpng -lsqlite3")]), [
    { id: "zlib", path: first.path, line: 4, token: "vendor/zlib.h" },
    { id: "curl", path: first.path, line: 5, token: "curl/curl.h" },
    { id: "libpng", path: second.path, line: 2, token: "libpng16/png.h" },
    { id: "sqlite", path: "Makefile", line: 1, token: "-lsqlite3" },
  ]);
});

test("disabled blocks, literals and misleading paths give no hits", () => {
  const source = file("read.cxx", "// comment \\", "#include <curl/curl.h>",
    'auto s = R"test(', "#include <zlib.h>", ')test";', 'puts("#include <sqlite3.h>");',
    "#if 0", "#ifdef SOMETHING", "#include <png.h>", "#endif", "#include <zlib.h>",
    "#else", "#include <mypng.h>", "#include <sqlite3.h.bak>", "#endif",
    "#if 1", "#else", "#include <zlib.h>", "#endif");
  assert.deepEqual(scan(source, file("README.md", "#include <curl.h>")), []);
  assert.deepEqual(scan(file("a.h", "#if 0", "#include <png.h>", "#else",
    '#include "sqlite3.h"', "#endif")), [["sqlite", 4, "sqlite3.h"]]);
});

test("CMake package and imported target tokens include multiline arguments", () => {
  assert.deepEqual(scan(file("CMakeLists.txt", "find_package(", "  SQLite3 REQUIRED)",
    "find_dependency(ZLIB)", "target_link_libraries(app PRIVATE",
    '  "CURL::libcurl" PNG::PNG)')), [
    ["sqlite", 2, "SQLite3"], ["zlib", 3, "ZLIB"],
    ["curl", 5, "CURL::libcurl"], ["libpng", 5, "PNG::PNG"],
  ]);
  assert.deepEqual(scan(file("lib/deps.cmake", "pkg_check_modules(CLIENT REQUIRED libcurl)",
    "target_link_libraries(app PRIVATE SQLite::SQLite3 z -lpng16)")), [
    ["curl", 1, "libcurl"], ["sqlite", 2, "SQLite::SQLite3"],
    ["zlib", 2, "z"], ["libpng", 2, "-lpng16"],
  ]);
});

test("CMake pkg-config declarations preserve version predicates and module order", () => {
  assert.deepEqual(scan(file("CMakeLists.txt",
    'pkg_check_modules(DB REQUIRED "sqlite3>=3.38.0" zlib>=1.2)',
    "pkg_search_module(HTTP QUIET libcurl<9)",
    'pkg_search_module(IMAGE REQUIRED "libpng=1.6.43")')), [
    ["sqlite", 1, "sqlite3>=3.38.0"], ["zlib", 1, "zlib>=1.2"],
    ["curl", 2, "libcurl<9"], ["libpng", 3, "libpng=1.6.43"],
  ]);
  assert.deepEqual(scan(file("deps.cmake", "pkg_check_modules(Z REQUIRED zlib>1.0)",
    'pkg_search_module(DB "sqlite3<=3.50")')), [
    ["zlib", 1, "zlib>1.0"], ["sqlite", 2, "sqlite3<=3.50"],
  ]);
});

test("pkg-config specs in comments, messages or unrelated names are ignored", () => {
  assert.deepEqual(scan(file("deps.cmake",
    '# pkg_check_modules(DB REQUIRED "sqlite3>=3")',
    "#[[pkg_search_module(Z zlib>=1.2)]]",
    'message("pkg_check_modules(HTTP libcurl<9)")',
    'pkg_check_modules(zlib REQUIRED "zlib-ng>=2" sqlite3x>=3 notlibpng=1.6 curlpp<2)',
    "pkg_search_module(PKG libcurl=>8 zlib>= sqlite3==3)",
    "find_package(zlib>=1.2)")), []);
});

test("only complete Make linker flags count, in their written order", () => {
  assert.deepEqual(scan(file("build/deps.mk", "LDLIBS += -lcurl -lpng16 \\",
    "  -lz -lsqlite3 # -lcurl")), [
    ["curl", 1, "-lcurl"], ["libpng", 1, "-lpng16"],
    ["zlib", 2, "-lz"], ["sqlite", 2, "-lsqlite3"],
  ]);
  assert.deepEqual(scan(file("GNUmakefile", "LDLIBS=-lzstd -lcurlpp -lsqlite30 # -lpng",
    "HELP='example -lz'", 'echo "link with -lcurl please"'),
    file("deps.cmake", "#[=[", "find_package(ZLIB)", "]=]", "# find_package(CURL)",
      'message("try find_package(SQLite3)")', 'message("PNG::PNG")',
      "find_package(MySQLite3)", "target_link_libraries(curl PNG::PNGfoo)")), []);
});

test("limits apply to all inputs, measured in UTF-8 bytes", () => {
  const { fileBytes, pathLength } = PORT_LIMITS;
  const full = file("big.c", "é".repeat(fileBytes / 2));
  assert.deepEqual(matchPorts(Array(4).fill(full)), []);
  assert.throws(() => matchPorts([...Array(4).fill(full), file("extra.h", "a")]), RangeError);
  assert.throws(() => scan(file("big.h", full.text + "!")), RangeError);
  assert.throws(() => matchPorts(Array(101).fill(file("tiny.c"))), RangeError);
  for (const input of [null, [null], [{ path: "bad.c" }], [file("a.h", "\0")],
    [file("a\nb.c")], [file("a".repeat(pathLength + 1))]]) {
    assert.throws(() => matchPorts(input), TypeError);
  }
  assert.deepEqual(matchPorts([]), []);
});
