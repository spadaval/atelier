---
schema: atelier.review
schema_version: 3
round: 2
commit: f6f131291af2cb741d16a63e5f9d5d0cf01f4941
reviewers:
- thread:delegated-task:command%3Amcp%3A288fa52a-2ef0-4ad8-8e69-bb7a991c537c%3Adelegate-task%3Aff27fe0d-a820-432f-84db-4f5215bb24f2
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T12:16:43.586721569Z
---

## Summary

I reviewed `6cdc8bb8d79f6b2dccc6917b36f1dd996daa3d59..f6f131291af2cb741d16a63e5f9d5d0cf01f4941`: the owner-copy selection, unread-owner refusal, new taken-item guard, their tests and the changed Report and README claims. I traced these through `openRepository`, both merge gates, `takeFinding` and the Markdown helpers. I left the unchanged checklist and scope at round 1's judgment.

`bun run typecheck` passed. All eight tests under "two clones of one forge" passed. Independent probes reproduced the three original scenarios and now get the intended refusals. Additional probes found the remaining owner bypass at both gates in Finding 1 and the false refusal in Finding 4. They use disposable repositories and the controlled forge, without network calls. The probes are in `/tmp/atelier-kv6l-round2-review.test.ts`.

The complete `bun test` run passed: 447 passed, 3 skipped, 0 failed. I could not read PR #402's CI: the T3 PR tool returned "This thread's project has no recognised remote. Pass host or url", including with the repository URL supplied. I did not rerun the mutation controls, exercise live GitHub, run the Rust baseline or perform heavy builds.

## Finding 1: A divergent local owner copy hides the fetched remote claim
Recommendation: fix now
Was: 1-gexo.1
Response: fixed in db7f52191ae535aa5cc21a4dc314af52e6f80eae
Now: kept

The original case is fixed when the chosen local copy is unmerged, but `ts/packages/core/src/changes.ts:179` still skips all owner assessment when that chosen copy is merged. `openRepository` can choose the local tip of a divergent pair even when only that local tip is merged (`ts/packages/core/src/repository.ts:484` and `:510`). The new inspection of `b.other` on line 182 is then unreachable, although the remote copy is unmerged and started.

The independent probe "a merged local copy does not hide a divergent unmerged remote owner" creates open `t-b`, clones it, and has clone 2 claim and push `t-b` as building. Clone 1 advances master with notes, points its local `t-b` at that master, and prepares a close. At merge the fetched remote owner diverges from the merged local copy. The close passes, the forge merges it and master moves, while the forge's `t-b` still holds `status: building`. A second probe pushes the claim only in `afterChecks` and reproduces the same bypass at the locked reread.

Judge the relevant unmerged owner copy even when the repository view chose a merged local copy. Preserve the rule that an actually merged copy alone holds no ownership. Add this two-clone case before the first gate and with the remote claim introduced during checks; both must refuse `started elsewhere` and keep the forge base unchanged. The initial refusal must precede pushing the close or opening its pull request. The existing tests cover neither boundary.

## Finding 2: An unreadable fetched owner record passes as an unstarted item
Recommendation: fix now
Was: 1-gexo.2
Response: fixed in db7f52191ae535aa5cc21a4dc314af52e6f80eae
Now: fixed

The new `unread` owner flag and `invalid records` refusal fix the original malformed-owner scenario. The regression covers a malformed owner already on the forge and one pushed during checks. Both pass, and the independent original probe now refuses. The merged-copy boundary in Finding 1 must also apply when assessing whether an unmerged owner is readable.

## Finding 3: Keeping the base settlement still lands the losing take's new item
Recommendation: fix now
Was: 1-gexo.3
Response: fixed in db7f52191ae535aa5cc21a4dc314af52e6f80eae
Now: fixed

`recordsKept` now checks newly filed items against the settlement in the merged review, even when the review itself is unchanged from the base. The two-take regression and independent original probe now refuse the losing generated item after retaining the winning review. The regression also proves that removing the losing item allows the branch to land. Finding 4 addresses a new false positive in recognizing these items.

## Finding 4: A code example is mistaken for a taken item's source
Recommendation: fix now

`ts/packages/delivery/src/merge.ts:426` applies the multiline `TAKEN_FROM` expression to the entire item file. It therefore treats an example inside a fenced code block, or a matching line in another section, as settlement provenance. This adds a merge refusal for valid ordinary items unrelated to taking a finding.

The independent probe "a code example of a taken item does not make an ordinary new item a take" files an ordinary open item whose Goal describes documenting the parser and contains a fenced Markdown example of `Taken from deferred finding t-d/1-rv.1, in .atelier/items/t-d/reviews/1-rv.md:`. No finding was taken. The merge refuses `settled` and tells the author to remove the item because that sample review does not mark it taken.

Recognize the source only at the actual opening line of the item's Goal, where `takeFinding` writes it, using the existing record and Markdown readers. Ignore fenced examples and matching text elsewhere. Add regression coverage for an ordinary item with the fenced example and with the text in another section; both must land while the existing losing-take regression still refuses.
