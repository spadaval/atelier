---
schema: atelier.review
schema_version: 3
round: 2
commit: fdeff188a686affad1934e1cf4a7d3e0e5b0b048
reviewers:
- thread:delegated-task:command%3Amcp%3Aa7c51b09-61eb-456f-8053-fc8633ea7c75%3Adelegate-task%3A8561caa0-1824-47aa-b2b3-4f97bcb2ab92
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-08T23:49:26.598417664Z
---

## Summary

Both round-1 reproductions now pass. I checked the changed implementation against the lead's name-based standards and name-and-directory coverage rulings, read the new tests against the pre-fix implementation, and reran the component tests. The base-side move retains the base's production guidance and rubric even when the branch weakens its old copy; the reused-name case prints both newly entered identities in show and merge. The assertions on authoritative guidance, entry count, moved directories and revision/path pairs would fail with the round-1 implementation.

I also drove the worktree's target/debug/atelier in scratch repositories outside the checkout. These covered branch moves with watch paths, a rename after approval, unrelated base advances, clean base merges, a clean base-side move after approval, invalid head and base catalogs, disabled components, and untouched paths. Every printed git show revision/path pair in the component tests and scratch briefs named an existing object. Clean base changes produced no spurious component entry. Invalid catalogs remained visible and review exited successfully. The moved-component line correctly identifies both directories and the authoritative base copy. No new mechanical gate is added.

The disabled case's review, show and merge output was byte-identical to the installed CLI, including a post-approval edit to another component directory. The installed CLI predates the components field and rejects an enabled config, so it could not supply an enabled-but-untouched byte comparison; I checked the empty rendering path and exercised that case instead. I did not rerun the full workspace suite, clippy or the eval harness in this focused second round. CI was still running when inspected.

Validation: cargo fmt -- --check; cargo test -p atelier-cli --test components -j 4 -- --test-threads=1 (12 passed); cargo test -p atelier-core components -j 4 (16 passed); cargo test -p atelier-core --test components -j 4 (13 passed); cargo test -p atelier-cli --test merge -j 4 -- --test-threads=1 (72 passed). Every test run used the required TMPDIR. The separate scratch probes found the coverage failure below in both show and merge, with successful atelier check and clean git merge-tree results.

## Finding 1: Critical: Keep the base's standards when an existing component moves
Recommendation: fix now
Was: 1-tx2h.1
Response: fixed in f191035447b64072c784620cb30e1aa83ec212a6
Now: fixed

The name lookup in Touch::touched now chooses the base's descriptor and documents after either a base-side or a branch-side move. The base-move regression reproduces the weakened branch rubric and clean virtual merge, checks that svc appears once with production guidance from backend/, calls out the old-path policy edits, and verifies the printed object exists. It passes. The branch-move and rename-in-place regressions also pass.

## Finding 2: Critical: Do not let a reused name hide a new component after approval
Recommendation: fix now
Was: 1-tx2h.2
Response: fixed in f191035447b64072c784620cb30e1aa83ec212a6
Now: fixed

The covered map now compares the name and head directory. The regression renames svc in place, adds a separate newsvc/ component reusing svc, and checks that both entered identities appear in show and merge without stopping the merge. It passes, as does the post-approval move regression. Finding 3 concerns a separate way that the historical coverage map can acquire entries the review never saw.

## Finding 3: Critical: Do not let a later base catalog invent coverage for an earlier review
Recommendation: fix now

The fifth Done when line and Ruling B fail at crates/atelier-core/src/components/touch.rs:239 and :250-258. The reviewed side is read against today's base, so then.touched uses descriptors and watch rules introduced after approval. It can mark a name and directory as covered even though the original brief contained no such component and the descriptor did not exist at review.commit.

Reproduction: with components enabled, submit and approve an addition of newarea/a.txt while neither catalog has a component there. On the base, add newarea/atelier-component.toml named newarea and its REVIEW.md. Cleanly merge that base into the item, then commit newarea/b.txt after approval. Both atelier check and git merge-tree --write-tree main HEAD succeed. Show prints only newarea/b.txt under Branch changes since approval, with no component-entry notice; merge also exits successfully without that notice. At the reviewed commit there is no newarea descriptor, but then.touched imports it from the later base and head_dir falls back to its directory, giving it historical coverage.

A second reproduction needs no new component: approve shared/a.txt while svc has no watch for shared/, add watch = ["shared/**"] to svc on the base, incorporate the base, then add shared/b.txt on the branch. The original review contains no svc standards, but show and merge again print no entry notice because the new watch retroactively matches shared/a.txt. Keep current-base authority for the standards while deriving coverage from what was actually touched at the reviewed commit. Add both regression cases in show and merge, and retain the passing clean-base-only cases so a base sync alone produces no notice.

## Finding 4: Useful: Describe the authority of added names accurately in the policy-edit notice
Recommendation: defer

At crates/atelier-cli/src/output.rs:1452, the notice says "The standards above are the base's, not these edits." A rename-in-place brief now contains both the old name with base standards and the new name with branch standards, followed by that sentence. The new-name entry explicitly says its documents are the branch's, so the notice contradicts the authority it just printed. Qualify the sentence to apply to names the base already has, preserving the explicit branch authority for added names. The individual entries are clear enough to merge without this wording change.
