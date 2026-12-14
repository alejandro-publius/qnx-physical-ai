import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { listRecipes } from "../lib/registry.mjs";
import { matchSources, SOURCE_LIMITS } from "../web/match.mjs";

const source = (text, path = "client.c") => ({ path, text });
const recipe = (id, ...steps) => ({ id, steps });
const scan = text => matchSources([source(text)], []).hits.map(hit => [hit.api, hit.step, hit.line]);

test("the shipped QNX example points to source lines and matching catalog entries", () => {
  const text = readFileSync(new URL("../examples/mailbox.c", import.meta.url), "utf8");
  const recipes = listRecipes();
  const { files, hits, matches } = matchSources([source(text, "mailbox.c")], recipes);
  assert.equal(files, 1);
  assert.deepEqual(hits.map(({ api, step }) => [api, step]), [
    ["MsgSendPulse", "pulse"], ["MsgSend", "ipc"], ["MsgReceive", "ipc"],
    ["MsgError", "ipc"], ["MsgReply", "ipc"],
  ]);
  for (const { api, path, line } of hits) {
    assert.equal(path, "mailbox.c");
    assert.ok(text.split("\n")[line - 1].includes(api + "("));
  }
  assert.deepEqual(matches[0], { id: "mailbox-pair", steps: ["ipc", "pulse"], score: 100 });
  assert.ok(matches.every(match => recipes.some(item => item.id === match.id)));
});

test("native pulse operations stay separate from synchronous IPC", () => {
  const hits = scan([
    "MsgSendvnc_r(coid, send, n, reply, 1);",
    "rcvid_t id = MsgReceivev(chid, msg, 1, NULL);",
    "if (id > 0) return MsgReply_r(id, 0, NULL, 0);",
    "MsgSendPulsePtr_r(coid, -1, code, ptr);",
    "return MsgReceivePulse_r(chid, &p, sizeof p, NULL);",
    "SIGEV_PULSE_INIT(&event, coid, -1, code, 0);",
    "SyncMutexLock_r(&lock);",
    "elapsed = ClockCycles() - start;",
    "int fd = shm_open_handle(h, O_RDWR);",
  ].join("\n"));
  assert.deepEqual(hits, [
    ["MsgSendvnc_r", "ipc", 1], ["MsgReceivev", "ipc", 2], ["MsgReply_r", "ipc", 3],
    ["MsgSendPulsePtr_r", "pulse", 4], ["MsgReceivePulse_r", "pulse", 5],
    ["SIGEV_PULSE_INIT", "pulse", 6], ["SyncMutexLock_r", "mutex", 7],
    ["ClockCycles", "clock", 8], ["shm_open_handle", "shm", 9],
  ]);
});

test("POSIX calls span comments and CRLF lines, preserving the identifier location", () => {
  const files = [
    source("/* setup */\r\n  if (pipe /* open */\r\n(fds) < 0) return;"),
    source("clock_gettime(CLOCK_MONOTONIC, &start);\rpthread_mutex_lock(&m);\nshm_open(name, flags, mode);", "pool.c"),
  ];
  assert.deepEqual(matchSources(files, []), {
    files: 2,
    hits: [
      { step: "pipe", api: "pipe", path: "client.c", line: 2 },
      { step: "clock", api: "clock_gettime", path: "pool.c", line: 1 },
      { step: "mutex", api: "pthread_mutex_lock", path: "pool.c", line: 2 },
      { step: "shm", api: "shm_open", path: "pool.c", line: 3 },
    ],
    matches: [],
  });
});

test("comments, literals, prototypes, definitions and unrelated member functions are ignored", () => {
  const text = [
    "// MsgSend(a); \\",
    "pipe(fds);",
    "/* MsgReceive()",
    "   MsgReply() */",
    'const char *s = "http://example/\\"MsgSendPulse()";',
    "const char ch = '\\'';",
    'auto help = u8R"tag(shm_open() "',
    'pthread_mutex_lock() )tag";',
    "#define pipe(fds) \\",
    "    pipe2(fds, 0)",
    "extern long MsgSend(int, const void *, size_t, void *, size_t);",
    "rcvid_t /* typedef */ MsgReceive(int, void *, size_t, struct _msg_info *);",
    "int MsgReply(int id) { return id; }",
    "void *p = &MsgSend;",
    "mock.MsgSend(); backend -> pipe(); adapter::shm_open();",
    "my_pipe(); MsgSendPulseOther(); MsgSend_v(); PIPE(fds);",
    "using std::mutex;",
    "auto count = 1'000; ::pipe(fds);",
  ].join("\n");
  assert.deepEqual(scan(text), [["pipe", "pipe", 18]]);
});

test("unfinished literals and comments cannot mask evidence in another file", () => {
  const { hits } = matchSources([
    source('R"help(MsgSend();\npipe();', "raw.cpp"),
    source("/* MsgReply();", "fragment.c"),
    source('const char *s = "MsgReceivePulse();', "pending.c"),
    source("MsgSendPulse(coid, -1, code, 0);", "ready.c"),
  ], []);
  assert.deepEqual(hits, [{ step: "pulse", api: "MsgSendPulse", path: "ready.c", line: 1 }]);
});

test("C++ standard clock and mutex types, and explicitly shared mappings", () => {
  const text = [
    "std::mutex lock;",
    "std::lock_guard<std::mutex> guard(lock);",
    "auto t = std :: chrono :: steady_clock :: now();",
    "mmap(NULL, sizeof(x), prot, MAP_PRIVATE, fd, 0);",
    "int unused = MAP_SHARED;",
    "mmap(NULL, sizeof(x), prot,",
    "     MAP_SHARED | MAP_ANONYMOUS, -1, 0);",
  ].join("\n");
  assert.deepEqual(scan(text), [
    ["std::mutex", "mutex", 1], ["std::lock_guard", "mutex", 2], ["std::mutex", "mutex", 2],
    ["std::chrono::steady_clock::now", "clock", 3], ["mmap", "shm", 6],
  ]);
});

test("ranking rewards coverage, penalizes extra probes and breaks ties deterministically", () => {
  const recipes = [
    recipe("z-profile", "ipc"), recipe("full", "pulse", "ipc", "clock"),
    recipe("none", "pipe"), recipe("both", "pulse", "ipc"), recipe("a-profile", "pulse"),
  ];
  const original = structuredClone(recipes);
  const text = "MsgSend();\n".repeat(200) + "MsgSendPulse();\n";
  const { hits, matches } = matchSources([source(text)], recipes);
  assert.equal(hits.length, SOURCE_LIMITS.hitsPerStep + 1);
  assert.equal(hits.at(-1).line, 201);
  assert.deepEqual(matches, [
    { id: "both", steps: ["pulse", "ipc"], score: 100 },
    { id: "full", steps: ["pulse", "ipc"], score: 80 },
    { id: "a-profile", steps: ["pulse"], score: 67 },
    { id: "z-profile", steps: ["ipc"], score: 67 },
  ]);
  assert.deepEqual(recipes, original);
  assert.deepEqual(matchSources([source("MsgSend(); MsgSendPulse();")], recipes).matches, matches);
});

test("no evidence yields no recommendations and no source text is returned", () => {
  const recipes = [recipe("basic", "pipe")];
  assert.deepEqual(matchSources([], recipes), { files: 0, hits: [], matches: [] });
  assert.deepEqual(matchSources([source('puts("pipe(...)");')], recipes),
    { files: 1, hits: [], matches: [] });
  const result = matchSources([source("pipe(private_name);")], recipes);
  assert.ok(!JSON.stringify(result).includes("private_name"));
});

test("rejects malformed inputs, binary NULs, oversize paths and excess UTF-8 bytes", () => {
  const { files, fileBytes, pathLength } = SOURCE_LIMITS;
  assert.throws(() => matchSources(null, []), /array/);
  assert.throws(() => matchSources([], null), /recipes/);
  assert.throws(() => matchSources([{}], []), /path/);
  assert.throws(() => matchSources([source("", "bad\nname.c")], []), /path/);
  assert.throws(() => matchSources([source("", "a".repeat(pathLength + 1))], []), /path/);
  assert.throws(() => matchSources([source(42)], []), /source text/);
  assert.throws(() => matchSources([source("a\0b")], []), /NUL/);
  assert.throws(() => matchSources(Array(files + 1).fill(source("")), []), /at most/);
  const megabyte = "é".repeat(fileBytes / 2);
  assert.throws(() => matchSources([source(megabyte + "x")], []), /1 MiB/);
  assert.throws(() => matchSources([...Array(4).fill(source(megabyte)), source("!")], []), /4 MiB/);
  assert.equal(matchSources([source(megabyte)], []).files, 1);
});
