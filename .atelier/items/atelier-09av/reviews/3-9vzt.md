---
schema: atelier.review
schema_version: 3
round: 3
commit: 187945fa4f8c413a266d0b946365261e421fd0f1
reviewers:
- thread:delegated-task:command%3Amcp%3Afe564fef-391c-4f07-9104-4e08820ea2a7%3Adelegate-task%3Afc5f7d3d-8f56-4ebe-b6b5-2c7261c574ff
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T19:42:17.830211572Z
---

## Summary

Checked the commits since round 2, from df9cf209e to 187945fa4, including the stored-object history reads, graft-file refusal, real-push regression, negative-control definitions, and revised Report and README. The response to 2-929u.2 holds: the remote-tip lookup, ancestry check and first-parent walk all ignore replacement refs. The earlier shallow-history and unknown-remote-tip guards remain in place.

Ran `bun test packages/cli/test/pre-push.test.ts`: 10 pass, including the successful-publication cases and all three earlier history regressions. Two additional disposable-repository probes used approved items, real Atelier merges and the source CLI's pre-push hook: a valid recorded merge still publishes when a replacement removes its second parent locally; a custom `GIT_GRAFT_FILE` that hides a direct base commit is refused, with the remote and merge record unchanged. Git resolves that custom graft location through the path lookup used by the guard. `git diff --check df9cf209e 187945fa4` passes.

No new findings. No implementation files were changed. The full suite, e2e, evals, mutation controls and hosted CI were not independently checked in this round.

## Finding 1: Critical: Replacement refs let an ordinary push publish a direct base commit
Recommendation: fix now
Was: 2-929u.2
Response: fixed in bf5c08fd3a4ba8d7ad63f9961c1974ffdf78c77b
Now: fixed

Commit bf5c08fd3 changes all three history commands to use `--no-replace-objects` and refuses the active grafts file before reading history. The real-push regression confirms that a replacement on a recorded merge cannot hide the direct base commit, and that a grafts file is refused; both leave the remote unchanged. The original successful-publication tests still pass. The additional probes confirm that replacement refs do not cause blanket refusal and that a graft file selected through `GIT_GRAFT_FILE` is covered.
