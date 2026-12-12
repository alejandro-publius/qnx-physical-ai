# Contributing a workflow or review

The registry travels with the Git checkout. Changes are local until another person imports the JSON or a maintainer accepts your Git contribution.

## Recipe

1. In the Builder, pick a new ID or bump the version. Choose 20–5,000 samples per probe. Example p99 budgets are whole nanoseconds and should reflect the deployment.
2. Select **Publish locally** to create `registry/<id>/<version>.json`. The portable CLI equivalent is `node hub.mjs publish ./recipe.json`. Existing versions cannot be overwritten through the Hub. Publication requires local hard-link support.
3. Run `npm test` and `npm run check`. Inspect the generated YAML for the intended target. Explain the use case, test environment, and reason for any threshold. Label host runs and target measurements separately.
4. Review the diff and propose the single JSON file in a pull request against the registry branch. If sending a file directly, the recipient can use **Import recipe** to inspect it in the Builder before publishing locally.

A recipe selects known probe IDs only. New executables and additional probe implementations need separate code review. Never put credentials, QNX images or license files in a contribution.

## Review a release

Open a workflow, choose its exact version and expand **Reviews**. Record a handle, rating from 1 to 5 and a note describing what you tested. **Save locally** creates `reviews/<id>/<version>/<handle>.json`. To exchange a single review, export its JSON and have the recipient run `node hub.mjs review ./review.json` in a checkout containing that release. Commit the resulting file to share it through the normal review process.

One review per handle and version is accepted. Handles are self-reported. Maintainers should check authorship, reject overwrites and review unusual data before merging. Review totals only reflect files in the current checkout.

## Reviewing changes

Run the CLI from a trusted checkout when inspecting someone else's JSON. Confirm a data contribution contains only the expected new files. Check that matches do not promise full application coverage and that performance claims name the actual environment. Never attach a self-hosted QNX runner to untrusted pull requests.

## Review a change to a pack

Use [Change requests](docs/change-requests.md) to compare the original with a proposed edit. Keep the starting pack in Git and change the JSON at its existing path on your branch. For a shorter reproducer, retain the full case and add the shorter one under a new ID. Run `node scripts/review-packs.mjs . BASE_SHA HEAD_SHA --run` using full commit IDs. Identify which results come from host programs, models or a QNX runner.

## Share a project pack

Use **Share → Exchange** to build a pack. Read the [catalog guide](docs/exchange.md) before adding a JSON file under `packs/`. Verify every release with `node scripts/catalog-packs.mjs`. Run your pack with the [host runner](docs/run-pack.md) and explain which checks require an external QNX target. Leave recordings and private project data out of contributions.
