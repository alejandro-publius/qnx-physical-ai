// Local lexical hints only. No includes, macros or build scripts are evaluated.
export const PORT_LIMITS = Object.freeze({
  files: 100, fileBytes: 1024 * 1024, totalBytes: 4 * 1024 * 1024, pathLength: 1024,
});

const headers = new Map([
  ["sqlite3.h", "sqlite"], ["sqlite3ext.h", "sqlite"], ["zlib.h", "zlib"],
  ["png.h", "libpng"], ["curl.h", "curl"],
]);
const packages = new Map([
  ["sqlite3", "sqlite"], ["zlib", "zlib"], ["png", "libpng"],
  ["libpng", "libpng"], ["curl", "curl"], ["libcurl", "curl"],
]);
const targets = new Map([
  ["SQLite::SQLite3", "sqlite"], ["SQLite3::SQLite3", "sqlite"],
  ["ZLIB::ZLIB", "zlib"], ["PNG::PNG", "libpng"], ["CURL::libcurl", "curl"],
]);
const links = new Map([
  ["sqlite3", "sqlite"], ["z", "zlib"], ["png", "libpng"],
  ["png16", "libpng"], ["curl", "curl"],
]);
const flag = token => token.startsWith("-l") && links.get(token.slice(2));
const blank = value => value.replace(/[^\n]+/g, " ");

// Keep simple quoted header names. Hide comments and multiline literals while
// retaining physical line numbers, including C++ raw strings and spliced // lines.
const sourceTrivia = /\/\/(?:\\\n|[^\n])*|\/\*[\s\S]*?(?:\*\/|$)|R"([^\s()\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?/g;
export function scanSource(text, record, include) {
  const clean = text.replace(sourceTrivia, value =>
    value.startsWith('"') && !value.includes("\n") ? value : blank(value));
  // Skip obvious disabled blocks. Keep both branches of unknown conditions.
  const branches = [];
  let active = true;
  for (const [i, line] of clean.split("\n").entries()) {
    const directive = /^\s*#\s*(\w+)\s*([\s\S]*)/.exec(line);
    if (!directive) continue;
    const [, op, rest] = directive;
    const condition = rest.trim();
    if (/^(if|ifdef|ifndef)$/.test(op)) {
      branches.push({ parent: active, taken: op === "if" && condition === "1" });
      if (op === "if" && condition === "0") active = false;
    } else if ((op === "else" || op === "elif") && branches.length) {
      const branch = branches.at(-1);
      active = branch.parent && !branch.taken && (op === "else" || condition !== "0");
      if (condition === "1") branch.taken = true;
    } else if (op === "endif" && branches.length) {
      active = branches.pop().parent;
    } else if (active && op === "include") {
      const match = /^(?:<([^>]+)>|"([^"]+)")\s*$/.exec(rest);
      if (match) {
        const token = match[1] || match[2];
        include?.(token,i+1,!!match[2]);
        const name = token.split(/[\\/]/).pop();
        const curl = /(?:^|[\\/])curl[\\/](?:easy|multi|urlapi)\.h$/.test(token);
        record(curl ? "curl" : headers.get(name), i + 1, token);
      }
    }
  }
}

function scanMake(text, record) {
  const clean = text.replace(/#[^\n]*|"(?:\\[\s\S]|[^"\\\n])*"?|'[^'\n]*'?/g, blank);
  for (const [i, line] of clean.split("\n").entries()) {
    for (const token of line.split(/[\s=,;]+/)) record(flag(token), i + 1, token);
  }
}

function scanCmake(text, record) {
  // Bracket arguments and bracket comments may contain entire fake commands.
  const clean = text.replace(/#?\[(=*)\[[\s\S]*?(?:\]\1\]|$)|#[^\n]*|"(?:\\[\s\S]|[^"\\])*"?/g,
    value => /^"[\w:.+~<>=-]+"$/.test(value) ? value.slice(1, -1) : blank(value));
  let command = "", depth = 0, arg = 0;
  for (const [i, line] of clean.split("\n").entries()) {
    for (const token of line.match(/[()]|[^\s();]+/g) || []) {
      if (token === "(") { depth++; arg = 0; continue; }
      if (token === ")") { depth = Math.max(0, depth - 1); command = ""; continue; }
      if (!depth) { command = token.toLowerCase(); continue; }
      const first = arg++ === 0;
      const dependency = command === "find_package" || command === "find_dependency";
      const pkgConfig = command === "pkg_check_modules" || command === "pkg_search_module";
      if ((dependency && first) || (pkgConfig && !first)) {
        // Only pkg-config takes inline version constraints. Preserve the source token.
        const name = pkgConfig ? token.replace(/(?:[<>]=?|=)\d[\w.+~-]*$/, "") : token;
        record(packages.get(name.toLowerCase()), i + 1, token);
      } else if (command === "link_libraries" || (command === "target_link_libraries" && !first)) {
        record(targets.get(token) || flag(token) || links.get(token), i + 1, token);
      } else if (["set", "add_link_options", "target_link_options"].includes(command)) {
        record(targets.get(token) || flag(token), i + 1, token);
      }
    }
  }
}

export function matchPorts(files) {
  const { fileBytes, totalBytes, pathLength } = PORT_LIMITS;
  if (!Array.isArray(files)) throw new TypeError("Expected an array of source files.");
  if (files.length > PORT_LIMITS.files) throw new RangeError("Select at most 100 files.");
  const encoder = new TextEncoder(), hits = new Map();
  let total = 0;
  for (const file of files) {
    const { path, text } = file ?? {};
    if (typeof path !== "string" || path.length > pathLength || !path.trim() || /[\x00-\x1f\x7f]/.test(path))
      throw new TypeError("Each file needs a valid path of at most 1024 characters.");
    if (typeof text !== "string" || text.includes("\0"))
      throw new TypeError("Expected source text without binary NUL characters.");
    const bytes = text.length > fileBytes ? Infinity : encoder.encode(text).length;
    if (bytes > fileBytes) throw new RangeError("A source file exceeds the 1 MiB limit.");
    total += bytes;
    if (total > totalBytes) throw new RangeError("Selected source files exceed 4 MiB in total.");

    const name = path.split(/[\\/]/).pop();
    const scan = /^(?:CMakeLists\.txt|.+\.cmake)(?:\.in)?$/i.test(name) ? scanCmake
      : /^(?:(?:GNU|BSD)?Makefile(?:\..+)?|.+\.(?:mk|mak|make)(?:\.in)?)$/i.test(name) ? scanMake
      : /\.(?:[ch](?:c|h|pp|xx|\+\+)?|inc|inl|ipp|tpp|m|mm)(?:\.in)?$/i.test(name) ? scanSource : null;
    if (scan) scan(text.replace(/\r\n?/g, "\n"), (id, line, token) => {
      if (id && !hits.has(id)) hits.set(id, { id, path, line, token });
    });
  }
  return [...hits.values()];
}
