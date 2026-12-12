---
schema: atelier.review
schema_version: 3
round: 1
commit: 6cdc8bb8d79f6b2dccc6917b36f1dd996daa3d59
reviewers:
- thread:delegated-task:command%3Amcp%3Ac089cbaa-d037-4531-b6e0-b1e02e7ed85d%3Adelegate-task%3A0a44cede-dd7b-493e-9643-f4f8c212c0f3
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T12:02:38.563293050Z
---

## Summary

I reviewed `master...6cdc8bb8d79f6b2dccc6917b36f1dd996daa3d59`, including the checklist rewrite, `fetchBranches`, both owner fetches, the merged-record checks, the new tests and the README. I followed the owner selection through `branchChanges` and `openRepository`, and the settlement writes through `takeFinding`, `dropFinding` and the record parsers.

`bun run typecheck` passed. The complete `bun test` run reproduced the Report: 444 passed, 3 skipped, 0 failed. All five new two-clone tests passed. I added three independent regression probes outside the checkout, runnable with `bun test /tmp/atelier-kv6l-review.test.ts` from `ts/`; all three failed their expected-refusal assertions because the forge merged the branch. Their scenarios are below. They use disposable clones and the existing controlled forge, with no network calls.

Using conflicts instead of transporting claim refs is a reasonable approach if the resulting merge preserves the whole settlement operation. The added validation does reject both settlement lines, replacing the landed line and removing the review, as reported. It does not cover the losing take's item, and fetching an owner ref does not ensure the gate judges the fetched owner. The checklist's intended guarantees therefore remain incomplete.

I could not read PR #402's CI through the T3 PR tool: it returned “This thread's project has no recognised remote. Pass host or url.” I did not rerun the Report's eleven mutation controls or exercise live GitHub, the Rust baseline, or heavy builds.

## Finding 1: A divergent local owner copy hides the fetched remote claim
Recommendation: fix now

`ts/packages/delivery/src/merge.ts:488-490` rebuilds the gate from the ordinary repository view after fetching the owner. That view chooses the local tip when local and remote owner branches diverge (`ts/packages/core/src/repository.ts:437`), and `branchChanges` reads only that chosen record for `owner.started` (`ts/packages/core/src/changes.ts:171-175`). It does not inspect the other copy.

I reproduced this with two clones: clone 1 created `backlog/close-b` while `t-b` was open, then created a local `t-b` branch from master and committed notes while leaving the item open. Clone 2 independently claimed `t-b` as `impl-thread` and pushed it. Clone 1's merge fetched that building owner branch, but its divergent local open copy won the view. The close passed both gates and the forge merged it, ending the item another clone was building.

Judge ownership from all relevant unmerged copies, including the owner ref just fetched, rather than allowing a divergent local open copy to erase a remote claim. Add a two-clone regression that expects `started elsewhere`, leaves the forge base unchanged and opens no pull request for this close. Apply the same ownership rule at the locked reread.

## Finding 2: An unreadable fetched owner record passes as an unstarted item
Recommendation: fix now

`fetchOwners` in `ts/packages/delivery/src/merge.ts:389-395` checks only Git transport success. A fetched branch whose item record cannot be parsed still returns success. The subsequent repository read retains the parse problem but leaves its owner record undefined; `branchChanges` turns that into `owner.started = false`. Neither the initial gate nor the locked reread refuses the unreadable owner. Reading the merged tree later cannot catch it, because that tree contains the closing branch's valid record instead.

In the independent probe, clone 1 prepared a close while `t-b` was open. Clone 2 claimed `t-b`, committed an invalid `status: broken` in its owner record and pushed the branch. Git could fetch the commit and its blobs. Clone 1 then merged the close successfully, although the owner's status and holder could not be determined. This is distinct from the tested missing-object case, which makes `git fetch` itself fail.

Require a present, readable item record for each existing owner branch before using its status to pass a close. Refuse an unreadable owner at both fetch sites and add regressions for a malformed owner already on the forge and one introduced during the checks. The forge base must stay unchanged.

## Finding 3: Keeping the base settlement still lands the losing take's new item
Recommendation: fix now

`recordsKept` in `ts/packages/delivery/src/merge.ts:407-436` protects the settlement line, but does not protect the item creation that `takeFinding` commits with it. Its prescribed resolution, keeping the base's line, can leave both clones' follow-up items on master for the same finding.

I ran two `takeFinding` calls for `t-d/1-rv.1` in separate clones before either landed. Each created a different item ID. The first branch landed and the second correctly conflicted. In clone 2 I merged `origin/master`, resolved the review by keeping the first clone's exact review text, and committed, leaving both newly filed items in the tree. The second `merge` succeeded. I verified that the forge's master contained both open item records, each created from the same finding, while the review named only the first item. The losing take's item was orphaned from the accepted settlement. Because the review now equals the base, it is absent from `changed`, so the new guard never examines it.

Preserve the item creation and its accepted settlement as one operation through conflict resolution: the losing take must not land its generated item merely by keeping the winning line. Add a take-versus-take regression for this resolution and require the losing branch to remove or otherwise explicitly resolve its duplicate item before landing. The Report's claim that transported claims would catch nothing more is not established by the existing take-versus-drop test.
