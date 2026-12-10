---
schema: atelier.review
schema_version: 3
round: 1
commit: ad62bee7992f3f6a82123d1df5594c2b7b4468b1
reviewers:
- thread:delegated-task:command%3Amcp%3A5b9445d0-fb23-48e4-b916-56bb937fbc4a%3Adelegate-task%3A7c114b3c-bcfe-433b-8813-769680c6090e
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-10T22:25:30.465306128Z
---

## Summary

Complexity: high. The change connects branch placement, foreign-item lifecycle checks, abandoned-work recovery and pull-request cleanup across the CLI and core.

Value: high. It completes the mission's branch-independent item updates and makes work on an abandoned branch recoverable.

Risk of merging: high. A missed lifecycle race can silently mark another implementer's active item done.

I reviewed the complete diff at ad62bee7992f3f6a82123d1df5594c2b7b4468b1 against master, the item and mission requirements, and the affected components' guidance. I traced each command's placement and publish hints, the recovery paths for committed and uncommitted records and findings, and the merge-time lifecycle and pull-request cleanup paths. The scope is justified by the mission's outcome.

`cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo nextest run -p atelier-core -p atelier-cli` passed: 606 tests passed and one was skipped by default. A separate run of the carriers, cleanup and publish integration tests passed all 40 tests. `evals/agent-factory/test.sh target/debug/atelier` passed every fixture and harness test. The pull request's CI was green at the reviewed head. The forge cleanup tests use the repository's fake forge; I did not close a live pull request.

An independent scratch-repository reproduction found the race below. The existing stale-close tests cover a start before the merge begins, but do not cover a start while the merge is running its checks.

## Finding 1: Critical: A start during merge checks bypasses the stale-close guard
Recommendation: fix now

Done when line 2 requires `atelier merge` to refuse a foreign close when the target has started on an unmerged owner branch. `crates/atelier-cli/src/merge.rs:1022` reads that owner branch only inside `started()`, which is called by `read()` before the merged-tree checks. After those checks, `finish()` calls `moved()` at line 510, but `moved()` checks only the merging branch, base and relevant checkouts, not the foreign item's owner branch. `atelier start` does not acquire the merge lock, so it can create that branch during this interval.

I reproduced this with an open `demo-ab12` on main:

1. On `backlog/close`, run `atelier close demo-ab12 'Nothing to build'` and commit the record.
2. Run `atelier merge` with `ATELIER_TEST_HOLD_AFTER_READ` and wait for its `.held` file. This stops after the final `read()`, at the beginning of the interval in which checks run.
3. In another worktree at main, run `atelier start demo-ab12`. It exits 0 and leaves the owner branch with `status: building`.
4. Release the merge. It also exits 0 and puts `status: done` on main. The owner's building branch remains unmerged, but the terminal base record now overrides it.

The same interval exists in production while merge checks and forge requests run. Include foreign owner claims in the final validation of merge's inputs, with the necessary coordination between starting and landing, and refuse a newly active claim unless explicitly skipped. Add a regression using the existing hold seam that starts the target after `read()` and asserts that the close cannot advance the base. The normal pre-existing-owner test must continue to pass.
