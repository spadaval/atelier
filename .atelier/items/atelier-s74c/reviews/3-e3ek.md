---
schema: atelier.review
schema_version: 3
round: 3
commit: e7b9f0b63630c24cbeb2e6730dfcf2250e60b3f3
reviewers:
- thread:delegated-task:command%3Amcp%3A4029a694-3569-45a7-9ac2-0e8972918e29%3Adelegate-task%3A69e676ee-789f-44b4-ac67-29053e5d365a
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-09T00:05:12.450383373Z
---

## Summary

Round 3 checked the commits since fdeff188a against the lead's settled Rulings A to C and verified the carried coverage finding. No new defect was found. The unchanged Goal, Done when and Scope still fit the mission's Outcome; there is no new Shrink finding.

`cargo nextest run -j 4 -p atelier-cli --test components` passed all 15 tests against this checkout's `target/debug/atelier`. This reran both round-2 reproductions and the opted-in-after-the-fork case in `show` and `merge`, including successful merges with the intended temporary-guard skip. The earlier regressions still pass: base-side and branch-side moves retain base standards and valid document objects; renames, reused names and moves after approval print the notice; lifecycle wording, nested components and policy-edit notices remain correct. Each printed document object in these cases is checked with `git cat-file -e`.

To check the tests' sensitivity without editing this checkout's code, a scratch source snapshot kept the current tests and substituted only the pre-fix `touch.rs` from fdeff188a. Exactly the three new coverage regressions failed, while the other 12 passed. With current sources, six additional scratch-only tests passed: a clean base merge into a reviewed component file followed by an unrelated base commit, catalog/watch/opt-in syncs with no branch edits, components disabled, and no component touched. These checked `show`, successful `merge`, and `show` after landing. The last two also checked that `review` adds no component section and the existing changed-path output remains intact.

Deferred point 2-2jsl.4 is fixed. The policy-edit notice now limits its base-authority statement to components the base already has. The rename-in-place regression pins that sentence alongside the added name's branch-authoritative document pointer.

`cargo fmt -- --check`, `git diff --check fdeff188a HEAD`, and `target/debug/atelier check` passed. The worktree's normal binary was rebuilt after the scratch experiment. The full workspace suite, clippy and evals were not rerun in this focused round; their prior results are left as reported. No change code was edited, and no subagents were started.

## Finding 1: Critical: Do not let a later base catalog invent coverage for an earlier review
Recommendation: fix now
Was: 2-2jsl.3
Response: fixed in 48ebdddcf7ebd5e2cfc0f4cfde7bda5d69e7d4ed
Now: fixed

Commit 48ebdddcf closes the cause: `entered` reads the historical catalog at `merge-base(current base tip, reviewed commit)` and at the reviewed commit, then derives coverage from that fork-to-reviewed diff. A component or watch rule added later on the base cannot populate the covered map, and an opt-out fork produces an empty covered map. Current-base authority for the notice's standards is preserved. All three regressions print the expected notice in both `show` and `merge`, with valid current-base document pointers; the sync alone remains silent. Substituting the old coverage logic makes exactly these three regressions fail.
