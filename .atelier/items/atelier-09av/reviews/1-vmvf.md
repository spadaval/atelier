---
schema: atelier.review
schema_version: 3
round: 1
commit: 43e25a6780b5e2ebed296b5df7fa6c27fb85a023
reviewers:
- thread:delegated-task:command%3Amcp%3A5f2ba570-7dd2-4a62-850d-2ddd07964593%3Adelegate-task%3A5435e036-3b2b-45fd-89af-bb2b887c6ab6
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T19:24:33.943233469Z
---

## Summary

Reviewed commit 43e25a6780b5e2ebed296b5df7fa6c27fb85a023 against each Done when line, including the hook, merge record and rollback, fixture changes, negative-control definitions, and README claims.

Ran `bun test packages/cli/test/pre-push.test.ts` (7 pass), `bun test packages/cli/test/hooks.test.ts` (5 pass), `bun test packages/delivery/test/merge.test.ts` (28 pass), and `bun run typecheck`. Ran `evals/agent-factory/test.sh ts/dist/atelier refused-push` against the existing executable (12 pass). `git diff --check` passes. Additional disposable-repository probes reproduced both failures below using real approved Atelier merges and real pushes through the source CLI's hook. No implementation files were changed. The full suite, e2e, mutation controls, and hosted CI were not checked.

Complexity: high, because merge and pre-push now share persistent clone-local state whose interpretation must agree with Git history.

Value: high, because replacing the Rust tool requires publishing approved work from repositories without a forge.

Risk of merging it: high, because incomplete history can silently admit unmerged work or discard remote work.

The hook plus a merge-written record is a reasonable choice over making merge push a plain remote automatically. Configuration names no such destination, and a failed outward push would still leave a local merge needing a safe publication path. The narrower record also correctly rejects hand-made merge messages. The new acceptance rule nevertheless needs the fix below; the passing fixtures do not establish safety for shallow history.

## Finding 1: Critical: Shallow history lets an ordinary push publish a commit outside an Atelier merge
Recommendation: fix now

The first Done when line requires a push bringing any commit outside an Atelier merge to be refused. `ts/packages/cli/src/hooks.ts:99-104` treats `git log --first-parent` as a complete account, but a shallow boundary silently truncates that account. Proving the remote tip is an ancestor through another parent does not prove that the first-parent interval was inspected.

Reproduced in a disposable clone and bare origin with the hook installed:

1. Build and approve two item branches from the published base R. Commit H directly on the local base, then merge the items through Atelier to create recorded merges M1 and M2. Both item branches forked before H.
2. An ordinary push of the base is correctly refused and identifies H.
3. Push M1 to the non-base ref `origin/archive`, then run `git fetch --depth=1 origin archive`. This makes M1 a shallow boundary.
4. Run an ordinary `git push origin master`. It exits 0 and the remote base receives H's file. The remote tip R is still known locally and is an ancestor through M2's second parent, while the first-parent log returns only recorded M2 and M1. No hook, record, or skip variable was altered.

The same incomplete-history assumption also permits losing remote work. With two legitimate recorded merges, publish M1, leave M2 local, and fetch origin with `--depth=1`. Advance the remote base from a second clone without fetching that new tip into the first clone. `git push --force origin master` then exits 0 and discards the second clone's commit. Because the advertised tip is unknown, line 100 skips the drop check, and the truncated first-parent log contains only recorded merges.

Require proof of both the complete relevant first-parent interval and preservation of the advertised remote tip before passing a base move. Refuse or require deeper history when a shallow boundary prevents that proof, and refuse a nonzero remote tip that cannot be resolved locally. Add real-push regression tests for both cases. Checking only whether the remote tip is known would leave the ordinary-push bypass open.
