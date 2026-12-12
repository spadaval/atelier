---
schema: atelier.item
schema_version: 3
id: atelier-09av
title: Let a base with a plain Git remote and no forge publish its Atelier merges
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa3fc072a-0f3f-4efe-84e2-a200a09a3c0f%3Adelegate-task%3A7b124848-a8ca-4810-8b44-bd70a4ed9de6
ready: null
trivial: null
caused_by: atelier-b5ms
created_at: 2026-12-12T18:14:06.865292949Z
---

## Goal

A repository whose base lives on a plain Git remote (a bare repository, or any host that is not a GitHub forge) can publish what `atelier merge` landed without passing a rule. Under the Bun build it cannot: `merge` moves only the local base, and the pre-push hook refuses every push that moves the base, so each push of merged work needs `ATELIER_SKIP`. The Rust tool's pre-push hook let such a base receive its own merge commits. atelier-b5ms dropped that exception, reasoning that this build's `merge` moves the base without a push; that covers the local move, not publishing it.

Found by atelier-gfm4: the `refused-push` eval's `test_an_approved_merge_pushed_passes` is marked as an expected failure until this lands.

## Done when

- [x] After an approved item merges with `atelier merge` in a clone whose origin is a bare repository and whose config names no forge, `git push origin <base>` succeeds with the hooks installed, and a push that brings any commit outside an Atelier merge is still refused. Tests cover both, in `ts/packages/cli/test/hooks.test.ts` or beside it.
- [x] `evals/agent-factory/scenarios/refused-push/test_grade.py` no longer marks `test_an_approved_merge_pushed_passes` as an expected failure, and it passes.
- [x] `ts/README.md`'s row for this behaviour says what this build does.

## Scope

The pre-push hook in `ts/packages/cli/src/hooks.ts`, or `merge` pushing the base to a configured plain remote, whichever the implementer shows is safer; the refused-push fixture; `ts/README.md`.

## Report

A clone with no forge whose origin is a plain Git repository can now publish what `atelier merge` landed with a plain `git push origin <base>`, and the pre-push hook still refuses anything else, a merge made by hand with Atelier's message included.

Path chosen: the pre-push hook passes the base's own merges, backed by a record `merge` writes. I did not have `merge` push the base itself, for three reasons. It would make every merge in a forge-less repository an outward action on a remote nobody named for it (no config key names a plain remote, and a remote may be a mirror or someone else's). A failed or interrupted push would leave a merged local base that the hook refuses to publish, so the hook would need this exception anyway. And a remote another clone pushed to first would need the fetch, judge-again and retry logic the forge path has, for no gain in safety.

How it works:

- `merge`, under its lock and before it moves the base, appends the merge commit's ID to `atelier-merged` in the clone's common Git directory (`ts/packages/delivery/src/landed.ts`). Every worktree shares that file, and no push or fetch carries it. If the move fails, the ID is taken back out.
- With no forge named, the pre-push hook (`ts/packages/cli/src/hooks.ts`) passes a push that moves the base only when every commit it adds to the base's first-parent line is named in that file, and the remote's tip is an ancestor of what is pushed. Otherwise it lists each commit outside a merge, or the remote commit the push would drop. With a forge named, every push that moves the base is still refused. `ATELIER_SKIP` passes either rule.
- The Rust tool's rule was weaker: it passed any two-parent commit carrying an `Atelier-Merge:` trailer, which `git merge --no-ff -m` can forge. Here such a merge is refused whether or not an approved review stands behind the branch.

Evidence per checklist line:

1. `ts/packages/cli/test/pre-push.test.ts`, ten tests, each a real `git push` to a bare origin through the pre-push hook in a repository whose config names no forge: an approved item merged with `merge` publishes, then a second one on top; two merges at once from a linked worktree; a hand commit alone, and under an approved merge, is refused and passes with `ATELIER_SKIP`; a hand merge with a real merge's message, for an unapproved and for an approved branch, is refused; a force push that drops a published merge is refused; a merge refused at the move leaves no record; with a forge named, a base move is refused. a shallow clone is refused, so a shallow boundary cannot hide a hand commit under recorded merges; a forced push over a remote tip this clone never fetched is refused; a hand commit hidden by `git replace --graft`, or by an `info/grafts` file, is refused. `bun test packages/cli/test/pre-push.test.ts`: 10 pass. With `recordLanded` removed, the first round's 7 tests had 5 failing.
2. The expected-failure marker is gone. The fixture's `approve_as` also committed the review by hand, which fails in this build because `verdict` commits it, so the marker hid a second failure; it now uses the shared `committed` helper. `evals/agent-factory/test.sh ts/dist/atelier refused-push` (after `bun run build`): 12 tests OK. `test.sh` now takes scenario names after the binary to run only their fixtures.
3. `ts/README.md`'s row says the behaviour is ported, narrower, and what differs from Rust; the "Setting up a clone" paragraph says the same. `evals/agent-factory/README.md` no longer lists the expected failure.

Also: eight negative controls in `ts/packages/cli/test/controls.ts` (the recorded-merge check, the drop check, the forge refusal, and taking the record back). `bun test/controls.ts`: all 16 guards caught. `bun run typecheck`, `hooks.test.ts`, `install.test.ts` and `delivery/test/merge.test.ts` pass locally.

Limitations:

- Writing the record file by hand passes the hook, as `--no-verify` does. The hooks guard against mistakes; a deliberate bypass still shows on the base as a merge commit Atelier never made.
- Only the clone that made a merge can publish it without `ATELIER_SKIP`. A merge fetched from another clone directly, not through the shared remote, is refused.
- The first push to an empty remote is refused, as in Rust, since the base's history holds commits outside any merge.
- The record file grows by one line per merge and is never pruned.
- A merge killed between writing the record and moving the base leaves a record of a commit that never landed. It is a merge judged onto its own first parent, so passing it later would publish a merge the gate accepted.
- A shallow clone cannot publish the base without `git fetch --unshallow` or `ATELIER_SKIP`, and a remote tip the clone has not fetched must be fetched first.
- A clone with an `info/grafts` file cannot publish the base until it is removed or converted to replacement refs, which the hook ignores.
- Not run locally: the full `ts` suite and `e2e.test.ts`, which CI runs.

### Responses

- 1-vmvf.1: fixed in 86fdd89c46718783dad6a4f5fb84efc08c1723dc
- 2-929u.2: fixed in bf5c08fd3a4ba8d7ad63f9961c1974ffdf78c77b
