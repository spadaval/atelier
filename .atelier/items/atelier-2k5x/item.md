---
schema: atelier.item
schema_version: 3
id: atelier-2k5x
title: Validate component descriptors in check and pre-commit, and forecast scoped checks in status and affected, with the new CLI
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-wee0
implementers:
- thread:delegated-task:command%3Amcp%3A403771f4-7fe3-449e-ae72-f4592616223b%3Adelegate-task%3Adf8e6fd8-9204-4f27-9f62-76838226c178
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T10:34:03.263858564Z
---

## Goal

Before cutover, the new CLI catches a broken component descriptor where the Rust tool does: at `check` and in the pre-commit hook, not first at merge. An agent can also see which merge checks its branch would run before it merges. atelier-wee0 ported only the merge's half (`select` in `@atelier/delivery`).

## Done when

- [x] `atelier-next check` validates every descriptor in the checkout, tracked or not yet added, and the pre-commit path validates every descriptor in the index, as `in_checkout` and `in_index` in `crates/atelier-core/src/components/worktree.rs` do, using delivery's `scan`.
- [x] `status` on an approved item and `affected [<base> [<head>]]` forecast the selection as `forecast` in `select.rs` does: a virtual merge, or the branch's changes since it forked where that conflicts.
- [x] The Rust tests for these paths are ported, and `ts/README.md` records any difference.

## Scope

The CLI's `check`, the hook it runs, `status` and a new `affected`. The review brief's component standards (`touch.rs`) and `show`/`log --component` stay out unless the cutover needs them; say which in the Report.

## Report

`atelier-next` now catches a broken component descriptor at `check` and on the pre-commit path, and shows which merge checks a branch's merge would run before it merges. Every answer comes from delivery's `scan` and `select`, the code `merge` acts on, so the forecast and the merge cannot disagree.

- `check` validates every descriptor in the checkout, tracked or untracked and not ignored, as `in_checkout` does (`catalogInCheckout` in `ts/packages/delivery/src/worktree.ts`). `check --staged` validates every descriptor in the index, the one `GIT_INDEX_FILE` names when set, as `in_index` does (`catalogInIndex`). `check --at REV` validates REV's committed descriptors. Each reads from the checkout's root and exits 1 on any problem. A descriptor that is a link, is not UTF-8 by path, cannot be read, or is unmerged in the index is a problem named by its path, never skipped.
- `status` forecasts each held item whose next action is `merge` (`heldForecasts` in `ts/packages/cli/src/components.ts`): its local branch merged virtually into the base tip, selected by the base tip's configuration and descriptors (`forecast` and `basePolicy` in `ts/packages/delivery/src/forecast.ts`). Where the branch conflicts it uses the branch's changes since it forked, and says so. `status --json` adds `forecasts`.
- `affected` with no revision forecasts `HEAD`, and says there is nothing to forecast on a mission's or backlog branch or when `HEAD` is in the base. `affected <base> [<head>]` selects between two commits by `<base>`'s configuration. Unknown revisions, missing configuration and invalid descriptors refuse with exit 1; a failing diff is an error.
- Nothing here runs a descriptor's commands.

Evidence:

- Checklist 1: `ts/packages/delivery/test/worktree.test.ts` ports `a_checkout_is_read_as_it_stands_and_its_index_as_staged`, the symbolic-link cases for the checkout and the index, and the non-UTF-8 path case, and adds a subdirectory start, an unreadable descriptor, an unmerged descriptor and `GIT_INDEX_FILE`. `ts/packages/cli/test/components.test.ts` drives `check`, `check --staged` and `check --at` through the CLI.
- Checklist 2: the same CLI test file ports `affected.rs`'s forecast, conflict, nothing-to-forecast, refusal, root-check and removed-component tests, and `scoped_checks.rs`'s `status` forecasts (base moved past, conflict, root-check paths, move and delete, invalid descriptors). Each `status` case then merges and checks that `merge` ran what was forecast. A further test shows a branch that turns `components` off and drops a check is still forecast by the base's policy. `worktree.test.ts` ports `selection.rs`'s virtual-merge and failing-diff cases for `forecast`.
- Negative controls, each run and then reverted: listing the checkout without `--others` failed 6 tests; dropping the unmerged check failed 1; reading an unreadable descriptor as empty failed 1; diffing the branch head instead of the merged tree failed 3; reading the policy at the branch failed 1; forecasting a backlog branch failed 1.
- Checklist 3: `ts/README.md`, section "Descriptors in `check`, and the forecast", records the differences. `bun run typecheck` passes and `bun test` passes (405 pass, 0 fail) on 65c3e0755.

Limitations:

- `check --staged` is only the pre-commit hook's descriptor rule. The hook's entry point (`check --hook pre-commit`) and its record rules are not ported, because installed hooks run the Rust tracker until the cutover. I did not name the command `--hook pre-commit`, so nobody can install a hook that silently skips the record rules. atelier-k2if ports or replaces the rest.
- `status` forecasts from the item's local branch, as `merge` reads it, rather than from the checkout's `HEAD`, and does not repeat the forge's steps (atelier-00p7).
- Scope: the review brief's component standards (`touch.rs`) and `show`/`log --component` are not ported. None of them judges a merge, so the cutover does not need them to keep its guarantees. atelier-k2if decides whether to port or drop each.

Question for the lead: the brief said validation in `check` reads committed revisions, while this item's checklist asks for the checkout as it stands, untracked files included, as Rust's `in_checkout` does. I followed the checklist. `check --at REV` reads a committed revision. If you meant plain `check` to read only commits, the change is small: `checkDescriptors` takes a `Where`.

### Responses

- 1-9rjb.2: fixed in 147303a4538c303845d5d2d51bba103219c7b6b4
- 1-9rjb.1: rebutted: Git 2.53 resolves a relative GIT_INDEX_FILE from the checkout root, not the caller directory: run from api/, GIT_INDEX_FILE=../.git/index git ls-files lists nothing and GIT_INDEX_FILE=.git/index lists api/atelier-component.toml. check --staged therefore reads the index Git reads in both invocations, before and after 147303a45, which now lists from the caller directory so Git alone resolves the path. The CLI test "check --staged reads the index a relative GIT_INDEX_FILE names as Git itself resolves it" pins that its verdict follows what git ls-files lists with the same environment, from the root and from api/.
- 2-wafc.3: fixed in 2a81d6ab898a147db6aaa55897fc53bb82b019a7
