# Review a change request

Open [Change requests](http://127.0.0.1:4173/#forks) or use the offline workbench. **Discussion** keeps a separate review for each exact request. Names and timestamps come from the people sharing the files. A local approval records an opinion. It has no effect on GitHub, the original pack, the proposed pack or any check result.

## Try a review

1. In the first warehouse example, open **Changes**. Event 3 exposes the stale count in the original receiver. Removing that event lets the old receiver pass.
2. Open **Discussion**, enter your name or team under **Reviewer** and choose **Before 1 · shift-restart** in **Review target**. Select **Request changes** and write “Please keep event 3. Without it we lose the stale-count regression test.” Choose **Request changes** to post it.
3. Select **Reply** under the thread, enter a response and choose **Add reply**. Use **Resolve thread** when the discussion is complete. **Reopen thread** lets you continue it. The full history remains visible.
4. Choose **Entire proposal** for a general comment or pick an **After** input to discuss its proposed version. **Approve** allows an optional message. **Comment** and **Request changes** require a message.

## Exchange reviews

Send **Request JSON** and the separate **Export review** file through a channel you trust. Review files contain the entire discussion, including names, times and resolved threads. Read the contents before sharing. The discussion panel makes no uploads.

The recipient chooses **Open request**, selects the request JSON, opens **Discussion** and chooses **Import reviews**. Select one or more `.review.json` files. A repeated entry appears once. Importing an earlier copy preserves later replies and reopened threads. If one person resolves a thread while someone else replies independently, the merged thread stays open until someone resolves it again.

If any file fails verification, the batch leaves the current discussion intact. Check that everyone used the same request, including its summary and author. Changing either creates a different revision, even if both packs stayed identical.

For an independent check, compare the full **Review checksum** with the sender's value before combining files. It identifies the entire current discussion, so adding a note or merging a second review changes it. Anyone can edit a file and recompute checksums. Confirm identities and important decisions separately.

## Storage and limits

Hub saves posted entries under the request checksum in this browser when storage permits. An unreadable copy stays untouched. If you see a temporary review warning, export before closing or reloading the page. Unposted text stays in the editor only.

- One review can contain up to 200 entries and 256 KiB of UTF-8 JSON, including indentation in the Hub export.
- Each import accepts up to eight files totaling 1 MiB.
- Names allow up to 64 characters. Messages allow up to 2,000 characters, including line breaks. Hub displays them as plain text.

## File contract

The [shared browser and Node implementation](../web/review-notes.mjs) rebuilds both packs and verifies the request before it accepts a review. The schema is `qnx-hub/review-notes-v1`. This file is separate from the command-line check report.

Each entry's SHA-256 covers the compact UTF-8 JSON of `{proposalSha256,action,reviewer,body,target,parents,createdAt}` in that key order. A general target is `null`. An input target is `{side,sha256}`, where `side` is `base` or `head` and the checksum must identify an input on that side. A reply or status change inherits the target and references the latest entries in its thread by sorted checksum. The outer SHA-256 covers `{schema,proposalSha256,events}` including entry checksums. Entries sort by distance from the thread root, then UTC timestamp and checksum. The parent links determine thread state.

Run `node --test tests/review-notes.test.mjs` for verification, merge and storage tests.
