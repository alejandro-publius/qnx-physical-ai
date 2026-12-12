# Review an Exchange change

A change request contains a starting [Exchange pack](exchange.md), a proposed replacement, a short reason and a self-reported author. Each input and pack has a checksum. The request checksum covers both snapshots, the reason and the author. A recipient can open this file without the sender's workstation or a remote account.

## See why a passing test can hide a bug

1. Open [Share → Change requests](http://127.0.0.1:4173/#forks) in the running Hub, or build the standalone page below and open it. Select **A passing test that lost the bug**.
2. The original receiver shows 9 at event 3. The correct count is 5. The edit deletes that stale update. In **Checks**, both fixed receivers still pass. Neither old receiver fails anymore.
3. In **Changes**, select **Try removing event 1**. This smaller case still exposes the bug, but loses the first session change. The coverage check blocks the replacement.
4. Select **Keep both tests**. A second test now isolates the failure and the original still checks the reconnect. Both fixed C receivers pass and both legacy receivers reproduce the failures. Open **Merge preview → Open in Exchange** to inspect all five inputs.
5. In **400 edits**, select event 3 and change its value to 5. The stale update now looks correct. A length check alone misses this edit. [Read the controlled study](replay-sensitivity.md).

```sh
node scripts/demo.mjs --forks --out changes.html
```

All six examples include recorded host checks. The parcel and scheduling changes affect models and leave the C programs and replay unchanged. The **400 edits** panel is available on requests based on the original warehouse pack. It recomputes model outputs in the browser. All four single-event deletions and all 396 substitutions of one count with another integer from 0 to 99 were also checked in host C. The results concern these two programs and this stream.

## Fork your own input

- Choose **Browse packs** to search the Git catalog or use a local pack. You can also open a shared pack in Exchange and choose **Fork this pack**.
- Select an input. **Find a counterexample** looks for [nearby settings](challenge.md). Use one suggestion or edit a copy under **Edit input JSON**. Apply the edit to the fork. The selected tool can open the input for deeper inspection.
- To change several entries or add new items, export a revised pack from Exchange and choose **Load revised pack**. You can also compare a complete Exchange draft with the selected pack.
- Enter the author and reason. **Review my changes** prepares a local request. **Changes** compares fields and results. The proposal contains only the inputs. **Save locally** keeps up to 12 requests in this browser within the stated storage budget. Export before closing a tab with unsaved work. Some browsers restrict local storage for standalone files.
- **Request JSON** shares both snapshots. **Review ZIP** adds separate pack files and a guide. The [Discussion panel](review-notes.md) imports and exports a separate conversation bound to this exact request. Names and approvals are self-declared. New input, author or summary changes create a different request.

The local web server accepts a request of up to 64 KiB for **Checks → Run both versions**. It executes only the Hub programs on the host. A pack contains up to 24 inputs and 256 KiB. Use the CLI for bigger requests up to 516 KiB. There are no browser uploads to GitHub.

## Reproduce a review

Use Node.js 22.14+, Bash and a C11 compiler named `cc`. Work from a trusted Hub checkout. Set `kit` to the absolute path of an extracted Review ZIP and choose an independently verified original. This example uses the repository's warehouse pack.

```sh
base=packs/warehouse.json
node scripts/proposal.mjs review "$kit/proposal.json" --base "$base"
node scripts/proposal.mjs review "$kit/proposal.json" --base "$base" --run --json
```

A dry review checks the proposal, prints the diff and reports preliminary concerns. It exits 0 for a valid review, even if it lists coverage concerns. A measured review returns the following codes.

| Exit | Meaning |
| --- | --- |
| 0 | Measured host checks passed and no enforced coverage check blocked the change. |
| 1 | Failed host check, removed input, relaxed check or lost replay coverage. |
| 2 | Invalid input, missing evidence, native probes requiring QNX or observations only. |

Inspect individual results even on exit 0. The host gate checks replay mismatches on both displays, event counts and categories, removed probes, reduced sample counts and relaxed or missing timing budgets. It cannot certify a hardware model. For example, **One more millisecond for Encoder** shows a modeled deadline miss even though the unchanged display receivers pass. Review timing and simulation tradeoffs separately. Native QNX results need an independent [target campaign](target-check.md).

To create a new request from two pack files, use a new output path. For a changed original, preview the merge separately.

```sh
node scripts/proposal.mjs create "$base" "$kit/head.pack.json" \
  --author "Lab team" --summary "Keep both restart tests" > proposed.json
node scripts/proposal.mjs merge proposed.json CURRENT.json
```

The merge command prints a candidate or reports conflicting edits. The browser offers **Merge preview → Load current pack**. Neither merges remotely. The matching algorithm uses exact input checksums first, then IDs and input families. Similar scenarios can be ambiguous. Inspect paired changes before accepting them. If both sides changed the same input incompatibly, rebuild the edit from the current copy. Run the checks again when merging creates a different combination.

## Review real Git changes

Run the following from a trusted version of Hub. The two revisions must be full local commit IDs. The repository can be a separate clone. The comparison reads pack blobs directly and leaves its checkout and index unchanged.

```sh
node scripts/review-packs.mjs REPO BASE_SHA HEAD_SHA --run
node scripts/review-packs.mjs REPO BASE_SHA HEAD_SHA --json
```

The first command runs original and proposed inputs at modified paths. The second produces a dry JSON inventory. Review new packs, exact renames and metadata manually. A deletion is blocking, including a move with changed inputs whose ancestry cannot be established. A blocked report exits 1 and incomplete evidence or invalid input exits 2. A manual-review report can exit 0. Check the reported status.

The [workflow](../.github/workflows/hub-ci.yml) summarizes pack changes on push. For pull requests into `qnx-hub` a separate job uses the review code from the base revision to compare that revision with the proposed merge. The job has read-only repository permissions. Protecting a branch or requiring a reviewer is a separate repository setting.
