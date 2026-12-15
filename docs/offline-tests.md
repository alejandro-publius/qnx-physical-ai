# Test Hub when local listeners are unavailable

From the repository root, run the full host suite with HTTP requests carried by in-memory streams.

```sh
QNX_HUB_TEST_HTTP=memory node --test tests/*.test.mjs
```

For a shorter run, use the six files that normally open local listeners.

```sh
QNX_HUB_TEST_HTTP=memory node --test \
  tests/integration.test.mjs tests/patch-check.test.mjs \
  tests/pulse-page.test.mjs tests/receiver-page.test.mjs \
  tests/release-replay.test.mjs tests/twins-integration.test.mjs
```

Use Node.js 22.14 or newer and the normal host prerequisites, including a C compiler, Git, Bash, Python 3.9 or newer and `unzip`. The guest adapter tests use temporary stand-ins for QNX tools. They need no installed QNX SDK or running VM. Set `HUB_PORT_INTEGRATION=1` with the [library prerequisites](open-source-libraries.md) to include the four C library runs. See the [field protocol](../twins/bench/field/protocol.md) for the optional pinned downstream checkout. The tests still compile samples, run CLI commands, extract archives and check their contents.

## What the result covers

[The HTTP fixture](../tests/helpers/http.mjs) supplies a fresh pair of Node streams for each request. Node's HTTP client sends bytes to the Hub server's HTTP parser, which runs the application handler and writes the response back through the pair. The port in each test origin is synthetic. Page tests read the returned status, headers and bytes through a `Response` object.

Both modes use the same assertions for session boundaries, malformed requests, saved reports, page assets, replays and downloaded kits. In memory mode, the ZIP test loads the server from the temporary CLI checkout and compares its output with real CLI export and install commands. The test output identifies the in-memory transport.

## Verify startup and loopback

On a host that permits local TCP listeners, run the default suite.

```sh
node --test tests/*.test.mjs
```

With `QNX_HUB_TEST_HTTP` unset or set to `loopback`, the tests bind to `127.0.0.1`. Only this mode checks TCP connections, native page fetches and the address printed by `hub.mjs serve 0`. A failed bind fails the test. There is no automatic fallback to memory mode.
