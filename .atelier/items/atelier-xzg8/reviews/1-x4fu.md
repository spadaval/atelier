---
schema: atelier.review
schema_version: 3
round: 1
commit: c895e2570a13c4fd8c9fbee2871f65735cab03ae
reviewers:
- thread:delegated-task:command%3Amcp%3A32711b2a-fa17-4120-8c7e-4e5e7cdc0747%3Adelegate-task%3A63636052-a7bb-42b1-99da-027247a9b8e5
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T06:41:01.340422756Z
---

## Summary

I read the diff from master to c895e2570a13c4fd8c9fbee2871f65735cab03ae, including the amendment and settlement operations, CLI dispatch, shared plan standing, orientation, tests and README. I compared the rules with Rust's PlanChange, plan_diff and settlement implementation. The amendment gate is a separate planGate composed into the CLI's item gate; mergeGate itself remains unchanged, as the Report discloses.

Validation passed: bun run typecheck; all 104 tests across 9 files with ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier; bun run build; the TypeScript record check; and the Rust baseline's atelier check on this checkout. GitHub's ts job for c895e25 also succeeded: https://github.com/spadaval/atelier/actions/runs/48942851656/job/150531757046?pr=376. I did not rerun the Report's external 56-guard mutation sweep or verify the remaining CI jobs. The baseline suite does not actually check every branch the new tests write, as Finding 3 explains.

I also ran independent disposable-repository reproductions for concurrent settlement and divergent local/remote branches. Both permit duplicate settlement despite the sequential tests passing.

## Finding 1: Two agents can settle the same finding on different branches
Recommendation: fix now

In ts/packages/core/src/deferred.ts:32-45, locate checks settlement only in the Session's previously read Work. takeFinding and dropFinding then commit through write, whose compare-and-swap protects only the destination branch. There is no shared guard covering the settlement check and write across different destination branches.

I created a done t-d with deferred finding 1-rv.1, opened two fresh sessions before either wrote, and ran takeFinding for that finding concurrently on backlog/take-0 and backlog/take-1. Both returned Success, created different open items, and committed different Taken lines for t-d/1-rv.1. Each destination ref was new, so neither compare-and-swap failed. These are two ordinary agents whose initial repository reads overlap, not a second call deliberately reusing a session after its own write.

Make the settlement check and commit reject this race across branches. Checking the old snapshot again, or refreshing once without protecting the subsequent write, does not establish the once-only rule. Add a deterministic concurrency test in which both callers read the unsettled finding before either writes and exactly one settlement succeeds, including a take competing with a drop.

## Finding 2: A settlement on a divergent remote branch is ignored
Recommendation: fix now

The loop in ts/packages/core/src/deferred.ts:40-44 examines only i.located.elsewhere. That view selects one tip for each branch name. When a local branch and its remote-tracking copy diverge, repository.ts selects the local tip; a settlement held only by the remote tip disappears from this check. This breaks the claim that a settlement on any other unmerged branch refuses another settlement even with a freshly opened Session.

I reproduced this with Fixture.withOrigin: take t-d/1-rv.1 into an item on backlog/settled, push that branch, then make the local backlog/settled diverge from its pre-settlement base with only an unrelated note in the review. origin/backlog/settled still contains the first Taken line. A fresh session exposes only backlog/settled with diverged: true and no settlement; takeFinding on backlog/again succeeds and creates a second item. No concurrent calls or missing fetch are involved.

Inspect both known tips when a branch diverges, or refuse settlement while a relevant divergent copy has not been resolved. Add a regression test retaining the remote Taken or Dropped line and assert that both new --from and drop refuse another settlement.

## Finding 3: Several test branches never reach the Rust checker
Recommendation: fix now

The final Done when and Report evidence 6 say every branch the new tests write is read by Rust atelier check. That is not what the tests run. In ts/packages/core/test/amendment.test.ts, the test ending at line 187 writes multiple review files but never calls rustCheck; the test ending at line 233 also omits it. The notes branch is deleted at line 207 before the later rustCheck. The final deferred.test.ts test likewise creates backlog/early without checking its fixture branches before disposal. Setting ATELIER_BASELINE does not change these omissions.

Run the Rust checker on all committed branch states the new tests promise to validate, including before deleting a fixture branch. A common fixture finalizer can cover surviving branches, but it also needs to account for the branch deleted inside the test. Keep intentional uncommitted invalid drafts outside that check, and update the Report to match the checks actually performed.
