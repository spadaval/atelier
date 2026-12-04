---
schema: atelier.review
schema_version: 3
round: 1
commit: c80a9fd335f7d48b693bf6cae8c8539bbfff40e7
reviewers:
- thread:delegated-task:command%3Amcp%3Ad2f0e2c7-ebe0-410e-8f2c-a453b1518c8f%3Adelegate-task%3A6bcaf603-f270-4bbf-86cc-aff38898acb8
model: gpt-6.2-astra
verdict: changes
created_at: 2026-12-04T04:08:39.232708291Z
---

## Summary

I checked the mission, six recorded decisions, and eight item checklists against the current review, record-writing, publishing, and cleanup paths. I used a temporary Git repository to check what a manually created sibling worktree looks like and what a global prune would remove. The proposed commands do not exist at this commit, so their end-to-end behavior remains for the delivery items to verify.

- **Complexity is high.** The plan changes how multiple generations of records, CLI commands, and Desk readers interpret a finding.
- **Value is high.** The recorded review history shows 34 extra blocking rounds, and the proposed first-round answers retain a record of the planner's decision.
- **Merge risk is high.** Shipping the cleanup criteria as written would authorize removal of a checkout that Atelier did not create.

## Finding 1: Critical: A sibling directory name qualifies a user's checkout for deletion
Recommendation: fix now

The mission promises to remove only Atelier-owned worktrees. The alternative in `architecture.md:124` and `atelier-gwq5/item.md:33` admits a sibling matching the naming convention. In a temporary repository I created a detached sibling named `demo-atelier-abcd` with plain Git at the base commit. It had no changes, ignored files, lock, or unattached commits. It meets the stated tests even though the user created it. Require positive evidence that Atelier created the checkout before including it in the deletion list or the count in status. Keep legacy siblings with ambiguous ownership. Include the manual sibling alongside a proven Atelier checkout in the acceptance test.

## Finding 2: Critical: Ordinary merge cleanup still prunes registrations across the clone
Recommendation: fix now

`atelier-gwq5/item.md:31` requires targeted cleanup only in `MergedCheckout::sweep`. Independently, `crates/atelier-cli/src/merge.rs:1294` invokes clone-wide `git worktree prune` when the merge-check checkout goes out of scope, including on a successful item merge. In a temporary repository, moving an unrelated checkout out of reach made its registration a candidate on the next global prune. The sweep criterion can pass while a normal merge still removes an external registration. Cover both exits and verify that an unrelated unavailable worktree remains registered after an ordinary merge with a merge check.

## Finding 3: Important: One-shot filing publishes a follow-up before its acceptance criteria are written
Recommendation: fix now

`atelier-gwq5/item.md:27` sends the result of `new --from` directly to merge. The current `taken_body` in `crates/atelier-cli/src/plan.rs:621` quotes the finding into Goal and leaves Done when and Scope empty. The command explicitly tells the gardener to write both (`output.rs:663`). One-shot publication removes that authoring step, settles the finding, and exposes an open item for another thread to start. Define what makes the resulting item ready to take and assert it on the merged base in the publish test. If a finding lacks the necessary criteria, preserve a way to complete the item before landing it and settling the finding.

## Finding 4: Useful: Exercise a structured record after the writer flag is turned off
Recommendation: defer

For `atelier-isfl` and `atelier-s3s8`, exercise a repo that opts in, records an answer, turns the flag off, and replaces that answer. At `atelier-isfl/item.md:27` YAML remains authoritative and conflicting Markdown is refused, while line 28 requires legacy writes with the flag off. Appending only a Markdown replacement would leave the old answer on display and block validation. Verify the write preserves other answers and leaves one effective, valid answer, or give a recoverable refusal before modifying the file.
