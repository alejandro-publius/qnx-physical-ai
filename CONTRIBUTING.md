# Contributing a workflow or review

The registry travels with the Git checkout. Changes are local until another person imports the JSON or a maintainer accepts your Git contribution.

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
