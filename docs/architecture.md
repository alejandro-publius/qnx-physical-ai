# How QNX Hub decides what a repair proves

A developer can discover software by industry. A maintainer needs a narrower answer. **Which source files, tests and target produced this result?** Hub stores those facts separately from the project listing.

~~~mermaid
flowchart LR
    D["Project directory"] --> P["Pinned source"]
    P --> S["Match C and C++ operations"]
    S --> T["Choose a workflow"]
    T --> B["Build a test bundle"]
    P --> A["Apply a proposed sample patch"]
    A --> I["Compare each program's inputs"]
    I -->|Exact match| R["Saved QNX observations"]
    I -->|Changed inputs| G["Request a new QNX run"]
    G --> V["Check target, controls and result"]
    R --> C["Check normal close and service loss"]
    V --> C
    C -->|All seven pass| K["Repair kit"]
    K --> M["Maintainer checks against own copy"]
    M -->|Explicit acceptance| L["New local version"]
~~~

## Discovery and source matching

The [project map](project-map.md) has two independent inputs. The [local extension](../tools/companion/extension.cjs) tells the [loopback service](../lib/companion.mjs) which file and line are active. The [comparison model](../web/project-model.mjs) derives the device state from the selected source set and observation rows. The [window](../web/map-window.mjs) moves the same controls and diagram between the page and a separate desktop window. Moving the cursor never creates a run.

For the display, the map uses three recorded source sets to distinguish the upstream version, the library changes alone and the full repair. The recorded dependency list for each program determines which clients use the active file. These lists describe the seven known builds.

Other C and C++ projects use a [source graph](../web/source-graph.mjs) built in memory from lexical matches. The browser walks reverse include edges in both snapshots to suggest possible dependencies. A shared map carries relative paths, SHA-256 hashes and a selected line. The receiving tab checks the file set and builds its own graph. The optional [public reader](../tools/probe-matrix/sources.mjs) resolves a single known hash to a fixed file and revision, checks both the Git object and the SHA-256, and returns the file for inspection. Folder imports run entirely in the browser.

The [reproduction runner](../lib/reproduce.mjs) knows two explicit tests. Its optional fetch reads only fixed files at named Git commits and compares each byte before compilation. Both host builds use temporary folders. Host reports are bound to the test, both input sets and both raw outputs. Agreement can reproduce a failure. Only the separate guest review path can supply a matching QNX result.

The [package index reader](../scripts/package-index.mjs) records per-CPU archive checksums, versions, origins, license fields and clean recipe revisions. The resulting [metadata](../web/package-index.json) is separate from the test registry. A package listing never grants a test result.

The [directory](../web/directory.mjs) combines reviewed [project metadata](../web/projects.json), dated reports, [tutorial links](../web/qnx-resources.mjs), built-in tests and the [workflow registry](../registry). A listing can point to an exercise. It has no fields for claiming a run. The browser accepts a local draft only after validation. A tab preview disappears on reload.

The [matcher](../web/match.mjs) recognizes six kinds of operations. For a set of detected operations A and a workflow’s probes B, a preset scores `2 × |A ∩ B| / (|A| + |B|)`. A nearby preset can miss a call. Hub uses all recognized operations to compose the draft. Macros, wrappers and application semantics can defeat a text matcher.

[Source checks](../web/source-checks.mjs) compare the SHA-256 of a selected file separately from the set of operations. Even a comment can change the hash while leaving that set intact. The [source pins](../tools/probe-matrix/sources.json) record the Git object, revision, path, SHA-256, operations and example line numbers. The [rescan](../tools/probe-matrix/sources.mjs) checks the object and file hash before matching. No external application is compiled in this step.

[Timing records](../tools/probe-matrix/README.md) describe Hub’s C probes. The 63 nonempty combinations ran five times on each of two QNX 8 x86-64 QEMU configurations. The user selects a threshold and can trace a timing back to a log. The [compiler](../lib/engine.mjs) creates a bundle for a selected target. Generating a bundle is separate from running it.

## Why service loss is a QNX test

The [resource manager](../twins/bench/i2c/selection/bus.c#L26-L65) registers `/dev/hub-i2c-test` and handles device commands. The QNX test uses a separate service process with simulated bus responses. That lets the test stop a service, leave the client running and examine the old handle. A replacement supplies a distinguishable byte. No physical Raspberry Pi timings or electrical behavior can be inferred.

| Observation | Normal close | Close after service loss |
|---|---:|---:|
| Close error | 0 | 9, `EBADF` |
| Library result | 0 | −4 |
| Expected program exit | 0 | 1 |
| Lock and cached handle after cleanup | Released and cleared | Released and cleared |
| Next byte read by the harness | 73 | 73 |

Inspect the [bad LCD pair](../twins/bench/i2c/recovery/apps.txt#L471-L472) and the [repaired pair](../twins/bench/i2c/recovery/apps.txt#L499-L500). Recovery alone would accept a caller that hides the error. The [guest proof](../tools/guest-proof/README.md) relates the compact rows to saved consoles and controls.

## Deciding which observations still apply

1. The [sample loader](../lib/repairs.mjs) constructs the pinned 11-file source set and checks the saved comparison records. The [patch reader](../twins/bench/i2c/checkout/diff.mjs) applies a supported textual diff in memory.
2. The [impact calculation](../twins/bench/i2c/checkout/impact.mjs) compares each client’s inputs with the [recorded suite](../twins/bench/i2c/checkout/suite.mjs). The full sweep covers 64 combinations × 7 programs × 2 conditions. The 896 observations share 44 distinct builds.
3. A changed build without matching results stays unresolved. The [return checker](../twins/bench/i2c/checkout/return.mjs) binds a separate result to the candidate. A matching host result can help diagnose the change. It cannot supply a missing QNX observation.
4. The [repair model](../web/repair-model.mjs) requires a complete pass for each program. In the [sensor comparison](combined-evidence.md), the QNX recording contains two test conditions for each program and four LCD controls. Every observation is checked again on import.

The [impact trial](impact-trial.md) compares the selected builds with a fresh host rebuild of everything. GNU Make selects the same 18 of 42 candidate builds. Hub also determines which QNX observations the next reviewer can reuse. [Try the edits in reverse](impact-trial.md#why-keep-a-fix-that-changes-nothing) to see why two different builds can give identical results.

## Two exchange formats

| Format | What crosses the boundary | What the receiver does |
|---|---|---|
| Project listing | Public repository, full revision, industry, problems and descriptive text | Validate fields, check attribution, then preview in a tab or review a catalogue change in Git |
| Sample repair | Full patch relative to upstream, source identities, target, test setup, observations and any returned result | Reconstruct the candidate against the receiver’s own copy. Check the parent and every observation before accepting a local revision |

The browser recognizes the two packaged display and sensor repairs. It rebuilds the expected ZIP from known inputs and compares the complete byte sequence. It never extracts the supplied ZIP. Repacking an equivalent ZIP will fail that check. Use the [CLI](../CONTRIBUTING.md#return-a-sample-repair) for the JSON record or a different patch.

A `hub.sample-repair/1` record contains a revision number, previous record digest and a complete patch against the pinned upstream version. The parent orders the decisions. It does not change the patch base. A contributor cannot make an unknown guest run authoritative by including it in a file. The maintainer supplies a separately trusted result or uses one of Hub’s pinned results. Hashes establish consistency. They do not authenticate a runner or reviewer.

The [local service](../lib/server.mjs) accepts the name and digest of a known example from the browser. It reconstructs that example itself. The [store](../lib/repairs.mjs) writes to a unique temporary file and links it into `sample-releases/` without replacing an existing revision. This requires local hard-link support. Every read rechecks the ordered history. An invalid or incomplete history blocks acceptance. Other projects remain accessible.

Treat accepted files in Git as reviewed inputs. Never copy an unreviewed directory into the trusted history. Check the maintainer’s files and recorded results before merging a change. Neither acceptance nor verification modifies an upstream repository.

## Test the boundaries

~~~sh
node --test tests/directory.test.mjs tests/repairs.test.mjs tests/integration.test.mjs
node scripts/repair-roundtrip.mjs
node tools/probe-matrix/sources.mjs
node tools/guest-proof/check.mjs
node tools/guest-proof/reuse-audit.mjs
~~~

The [browser exchange test](../scripts/repair-browser.cjs) uses separate browser contexts, a temporary server checkout and the [offline build](../tools/tour/README.md). It exercises the real project form, local file comparison, two accepted versions, a damaged ZIP and a stale parent. The offline build embeds the reviewed data and keeps session decisions in memory.
