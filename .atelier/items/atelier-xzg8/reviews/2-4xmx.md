---
schema: atelier.review
schema_version: 3
round: 2
commit: 70b17cb902c7a3c79cc38c3b7ed2df57981e96db
reviewers:
- thread:delegated-task:command%3Amcp%3Abffe8ff7-b3c2-4857-b302-2962082f6d99%3Adelegate-task%3A16d0b117-f7a3-4b68-a8c4-3e443e1fe843
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T06:54:02.181333876Z
---

## Summary

The cross-branch settlement race is fixed. Findings 2 and 3 remain open in narrower cases: a merged local branch hides its divergent remote settlement, and a newly deleted fixture branch still escapes the Rust checker.

I reviewed the changes since c895e257 through 70b17cb9, including the integration with the merged base resolver. `bun run typecheck` passes. With `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier` (Rust 0.11.0), the full suite passes: 135 tests, 0 failures. Separate disposable-repository checks held two callers immediately before their atomic ref updates; take/take, take/drop and drop/drop each produced exactly one success and one `WriteRefused:claimed`.

I also reproduced the remaining divergence case with existing record settlements and no local claim ref, traced which fixture commits reach the Rust checker, and ran the divergence test in a disposable source copy with its remote-copy guard removed. A traced test rerun exposed the pre-existing random-suffix assertion in Finding 4; selecting the valid suffix `zzzz` reproduces that failure deterministically. The real checkout's source files were unchanged.

I did not repeat the first round's whole-change review. I could not verify CI for 70b17cb9: the T3 PR reader could not resolve this scratch thread's remote, and the public Checks page showed the earlier c895e25 head.

## Finding 1: Two agents can settle the same finding on different branches
Recommendation: fix now
Was: 1-x4fu.1
Response: fixed in e353a05d27f49018402888bf29de1e6fbcfea8ed
Now: fixed

`commitChange` now compare-and-swaps the settlement claim and destination branch in one `update-ref --stdin` transaction. The live claim check also rejects callers whose sessions predate the first settlement. The added tests cover competing claims and a branch-update failure without a partial claim. My forced overlapping take/take, take/drop and drop/drop checks each leave one winning branch and refuse the loser as `claimed`.

## Finding 2: A settlement on a divergent remote branch is ignored
Recommendation: fix now
Was: 1-x4fu.2
Response: fixed in e353a05d27f49018402888bf29de1e6fbcfea8ed
Now: kept

The earlier reproduction, with both copies unmerged, is now refused. However, `repository.ts:431-435` still skips the pair when the selected local tip is merged, before examining `tip.other`. Its divergent, unmerged remote copy then never reaches the new loop in `deferred.ts:44-48`.

I reproduced this with a done `t-d` and an ordinary `Dropped by someone: Superseded` settlement committed on `backlog/settled` and pushed to origin, without a local claim ref, as with settlements made by Rust or fetched from another clone. I restarted the local `backlog/settled` from the base, committed an unrelated note, and merged that local branch. `origin/backlog/settled` still held the settlement and was unmerged. A fresh session reported no `elsewhere` copy for `t-d`; both `takeFinding` and `drop` on `backlog/again` succeeded in separate fixtures. Without merging the local copy, both correctly refused the same setup.

Count each unmerged copy even when its other copy has merged. Add a regression fixture whose existing settlement has no local claim ref. The new test at `deferred.test.ts:135-145` retains the claim written by `takeFinding`, so that separate guard masks a missing remote-copy check: removing the entire `c.other` read from `deferred.ts` in a disposable source copy still leaves that test passing. The new guard needs a negative control that actually fails when it is removed.

## Finding 3: Several test branches never reach the Rust checker
Recommendation: fix now
Was: 1-x4fu.3
Response: fixed in e353a05d27f49018402888bf29de1e6fbcfea8ed
Now: kept

The teardown checks the surviving branches omitted in round 1, and `backlog/notes` is now checked before deletion. The new concurrency test introduces another missed state: `deferred.test.ts:127` deletes `backlog/drop-0` without first calling `rustCheck`. Its settlement says `Not needed`; the replacement `backlog/drop-1`, later retained as `keep`, says `Covered elsewhere` and is a different commit.

I wrapped Git branch deletion and the real Rust baseline to trace repository/commit pairs during the amendment and deferred tests. The `backlog/drop-0` commit appeared in a deletion but never in a Rust check. All other deleted tips eventually appeared in a check, with `backlog/notes` checked before deletion. Run the Rust checker on `backlog/drop-0` before deleting it, so the final Done-when and the revised Report evidence 6 hold for this new branch too.

## Finding 4: The duplicate-review assertion depends on a random filename
Recommendation: defer

In `amendment.test.ts:169-180`, `openReview` chooses a random suffix, then the test assumes the fixed name `2-zdup` sorts after that review. `planStanding` sorts reviews by suffix and counts the first independent verdict per reviewer. If the random suffix sorts after `zdup`, `2-zdup` counts and its `notCounted` is null, failing the assertion even though only one verdict counts.

This happened in the traced rerun. In a disposable copy, passing `{ suffix: () => "zzzz" }` to that `ok` call reproduces it deterministically. Give this test a fixed suffix that expresses the ordering it expects, or assert the one-verdict rule without assuming which random filename sorts first. These lines were already present at c895e257; this does not invalidate the delivered behavior, so it is deferred under this round's unchanged-code rule.
