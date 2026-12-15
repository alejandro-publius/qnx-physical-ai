# Contribute to QNX Hub

The registry travels with the Git checkout. Changes are local until another person imports the JSON or a maintainer accepts your Git contribution.

## List a project

1. Start [the marketplace](README.md#run-the-marketplace). Choose an [industry](docs/industries.md) and a problem, then **Contribute** → **List a project**. The form preserves those choices. Add any other fields where the code is useful.
2. Enter a short lowercase ID, public GitHub owner and repository, and full 40-character commit ID. Describe the task, what runs on QNX and the platform the author documents. Give readers useful search terms. Explain any limitations.
3. Choose **Preview listing**. Check that the link reaches the intended revision and review the upstream licence. Choose **Download listing**. Another developer can use **Contribute** → **Open project listing** to review the JSON. **Add to this tab** lets them search it until reload.
4. For a permanent entry, review the file from a trusted checkout with `node scripts/check-listing.mjs proposed.json candidate.json`. This creates a new candidate catalogue without touching the current one. Check the difference against [web/projects.json](web/projects.json). Only the proposed object should be new. Add the reviewed entry to that file in your branch.
5. Run `node --test tests/directory.test.mjs`. Try the project under each selected industry. [Rebuild the offline app](tools/tour/README.md) so it includes the change. Keep the listing and any changes to executable code in separate reviews.

Hub checks the fields, known categories, uniqueness and revision format. The reviewer checks the repository, source and attribution. Listing a project confers no test result. External links are optional. No external source is fetched when previewing a listing.

## Make a behavior reproducible

Start with one question an engineer can answer from the output. The [alarm comparison](docs/project-map.md#try-another-teams-alarm-code) asks whether a monitor clears a warning while an input is missing. Keep the upstream license and revision, list the exact files used, supply one input sequence for both revisions and include a normal control. Record what changed at the moment of failure. Credit the author of the fix separately from the author of the test.

Use the [test driver](tools/reproduce/probe.c) and [input record](tools/reproduce/record.json) as examples. Keep scripts from an unreviewed project out of a comparison. Indicate whether observations came from a host, a QNX guest or a board. Run `node --test tests/project-map.test.mjs` and rebuild the [offline tour](tools/tour/README.md) when changing a comparison.

## Return a sample repair

Start with the [repair codelab](docs/repair-codelab.md). To rehearse the exchange in temporary directories run `node scripts/repair-roundtrip.mjs`. For a real exchange, start with the same local history on both sides. These commands run at the repository root with Node.js 22.14+ and Git.

~~~sh
# Contributor, in a checkout without an accepted repair
node hub.mjs propose-repair --callers proposed.json

# Maintainer, in a second checkout with the proposed file
node hub.mjs inspect-repair proposed.json
~~~

Review the full patch, upstream revision, records and target. Compare the digest with the contributor’s copy. If satisfied, run the following in the maintainer’s checkout.

~~~sh
node hub.mjs accept-repair proposed.json
node hub.mjs repairs
node hub.mjs check
~~~

Acceptance writes a new, numbered file in `sample-releases/` next to the registry. It requires a filesystem with hard-link support. Share the reviewed file through normal code review. Keep earlier numbers unchanged. A second proposal from the original checkout will be stale until it has the first release. After both copies have v1, try `node hub.mjs propose-repair --sensor next.json`.

For a different sample patch, use `node hub.mjs propose-repair change.patch new.json qnx.json`. Each change is a complete diff against the [pinned upstream source](twins/bench/i2c/checkout/NOTICE.md). Omit the last argument only when the archive already covers every required build. A host-only run is insufficient. The maintainer must independently trust any new QNX result and supply it as the last argument to both `inspect-repair` and `accept-repair`. [Reproduce the target run](twins/bench/i2c/checkout/README.md#run-a-new-qnx-comparison) before making that decision.

Treat accepted Git history as a trusted input. A digest can show a change to bytes. It cannot prove who ran a test. Don’t import someone’s proposed file by copying it straight into the release directory. Use the verifier in your own checkout. [Read the full decision process](docs/architecture.md).

## Report a problem

Include the project, revision, QNX version, CPU architecture and whether the result came from a host, QEMU, a board or browser playback. Give the smallest steps that reproduce it, the expected observation and the one you saw. Include one passing control when possible. Remove private paths, device identifiers, customer or patient information, proprietary code and SDK files.

## Add a workflow

1. In **Workflow builder**, choose a new ID or update the version. Choose 20–5,000 samples per probe. Example p99 budgets are whole nanoseconds and should reflect the deployment.
2. Select **Publish locally** to create `registry/<id>/<version>.json`. The portable CLI equivalent is `node hub.mjs publish ./recipe.json`. Existing versions cannot be overwritten through the Hub. Publication requires local hard-link support.
3. Run `npm test` and `npm run check`. Inspect the generated YAML for the intended target. Explain the use case, test environment, and reason for any threshold. Label host runs and target measurements separately.
4. Review the diff and propose the single JSON file in a pull request against the registry branch. If you share a file directly, the recipient can select **Import workflow** to inspect the JSON file before publishing locally.

A workflow file can reference only known probe IDs. New executables and additional probe implementations need separate code review. Never put credentials, QNX images or license files in a contribution.

## Review a release

Open a workflow, choose its exact version and expand **Reviews**. Record a handle, rating from 1 to 5 and a note describing what you tested. **Save locally** creates `reviews/<id>/<version>/<handle>.json`. To exchange a single review, export its JSON and have the recipient run `node hub.mjs review ./review.json` in a checkout containing that release. Commit the resulting file to share it through the normal review process.

One review per handle and version is accepted. Handles are self-reported. Maintainers should check authorship, reject overwrites and review unusual data before merging. Review totals only reflect files in the current checkout.

## Review changes

Run the CLI from a trusted checkout when inspecting someone else's JSON. Confirm a data contribution contains only the expected new files. Check that matches do not promise full application coverage and that performance claims name the actual environment. Never attach a self-hosted QNX runner to untrusted pull requests.
