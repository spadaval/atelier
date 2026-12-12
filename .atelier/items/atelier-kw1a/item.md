---
schema: atelier.item
schema_version: 3
id: atelier-kw1a
title: Give gardeners history and change analysis with evidence they can inspect
status: changes_requested
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-svrd
implementers:
- thread:delegated-task:command%3Amcp%3Adfd0b7ae-c174-43ae-9944-4cf45f5aac28%3Adelegate-task%3A094e2adf-784d-4e90-a5f3-eabe5a4705ea
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:40:13.665538794Z
---

## Goal

Let a gardener trace a pattern in past work back to concrete examples and decide where an investment would pay off, with evidence another agent can check. The spike's survey showed the shape: changed paths counted once per item, with an item that needed repeated review to inspect and a comparable one that went smoothly.

## Done when

- [x] `atelier-next` reports, from merged items and their reviews, which paths and components changed most often, how many of those items needed more than one review round, and for each an item to inspect and one to compare, with the revisions they were read at.
- [x] The analysis is exercised on this repository's real history and on a disposable repository with known answers, including a control where frequency alone would wrongly implicate a file.
- [x] A gardener can turn a finding into follow-up through existing items (filing one with the evidence, or naming an open item it bears on), with no new record type.

## Scope

Reading only. Ships through the `latest` workflow's gardening brief from atelier-7wah, or on its own if that lands later.

## Report

A gardener can now run `atelier-next patterns` to see which paths and components merged items changed most often, and how often those items needed another review round compared with all attributed items. For each path or component it names an item to inspect and one to compare, with their merge commits. The run reads only, prints the command that reproduces it (`--at <tip>`), and reports each done item it cannot attribute as unknown, with the reason.

### What landed

- `ts/packages/core/src/patterns.ts`: `patterns(git, view, { top })` returns `atelier.patterns` version 1. An item's changes are the diff of the one merge of its own branch on the base's first-parent history against that merge's first parent, records left out. A done item is unattributed when it has no such merge, more than one, or when its merge also made another item done (carried work, or an item closed on that branch). Review rounds are the distinct rounds recorded at the merge. An item with no review counts in no share. Components come from the `atelier-component.toml` descriptors at the base tip.
- Each row (a path or a component) gives its items, how many have reviews and how many needed more than one round, and `aboveBaseline`. That is set only when at least two of its items have reviews and their share of repeated rounds is larger than the share across all attributed items. The item to inspect has the most rounds. The comparison is the one-round item sharing the most changed paths with it, then the nearest merge in time. The row also lists open items whose title or body names the key as a whole name (`bearsOn`) and gives an `evidence` paragraph with the re-run command.
- `ts/packages/cli/src/patterns.ts`: the `patterns [--top N] [--at REV]` command and its wording. `main.ts` gains its import, help line, `READS` entry, `--top` option and one dispatch line. `ts/README.md` has a new "Patterns in delivered work" section.

### Evidence for the checklist

Run in `ts/`: `bun run typecheck` passes, and `bun test` gives 183 pass, 1 skip, 0 fail (no `ATELIER_BASELINE` set; the Rust comparison runs in CI).

1. The report. `packages/core/test/patterns.test.ts` builds a disposable repository with known answers and asserts:
   - which items are attributed (t-a to t-f, t-i) and the reason for each that is not: t-g was closed on the base, t-h's branch merged twice, t-j merged only inside t-k's branch, and t-k's merge also made t-j done;
   - the paths per item. t-b merged the base in after t-a landed, so t-a's `CHANGELOG.md` is not t-b's, and no `.atelier/` record path is counted;
   - rounds and verdicts read at the merge, and the baseline (2 of 6);
   - for `lib/hot.rs`: inspect t-a (3 rounds) and compare t-d (2 shared paths), with their merge and parent commits;
   - component rows, including a descriptor added after the merges;
   - `--at` at an earlier revision and `--top`.

   `packages/cli/test/cli.test.ts` covers the text, `--json` and a bad `--top`.
2. Real history, read-only. `bun packages/cli/src/main.ts patterns --repo .. --at a0d991ea9` (master when I started):
   - 141 done items: 136 attributed, 5 unknown with no merge of their branch (atelier-5q9j, atelier-613a, atelier-8i86, atelier-e7iy, atelier-wd1i). atelier-5q9j was closed on `backlog/kdnh-refine-eegm-close-5q9j`. That is the only merge in the history that made another item done, and it is not an item's merge.
   - Baseline: 79 of 136 needed more than one round. Top paths: `docs/design.md` (37 items, 23 repeated, above baseline; inspect atelier-v958, 8 rounds, merge 4c57cb82d2fc; compare atelier-nl43, 1 round, merge 8fcc22c8808b, 29 shared paths) and `crates/atelier-cli/src/output.rs` (35 items, 24 repeated).
   - Components: `atelier-cli` 50 items (31 repeated), `atelier-core` 39 (23), and 93 items under `(no component)`, which includes all of `ts/`, since `ts/` has no descriptor.
   - I checked one row by hand: `git diff --name-only d1f6a1912^1 d1f6a1912` without records lists 22 paths, and `git ls-tree` at that merge shows atelier-8ich's five review rounds. The report gives the same.
   - The run takes about one second.
3. Frequency control. In the fixture, `CHANGELOG.md` changed in the most items (5), but only 1 of them needed another round, below the 2-of-6 baseline, so it is not marked. `lib/hot.rs` changed in 3, with 2 repeated, and is marked. On real history the same thing happens: `evals/agent-factory/README.md` is the fourth most changed path (27 items), but 15 of 27 is below the 79-of-136 baseline, so it is not marked.
4. Follow-up through existing items. The test "a finding becomes an ordinary item with its evidence..." files an item with the existing `file` operation on `backlog/garden` and puts a row's `evidence` under its Goal. After that branch merges, the next run lists the new item under `bearsOn` for `lib/hot.rs`, beside t-open, and the delivered analysis is unchanged. No new record type or status is involved. A path named only inside a longer one (`lib/hot.rs.bak`, `data-lib/hot.rs`) does not count as a mention.
5. Negative controls. A script removed each guard in turn and ran the two test files. All ten removals failed at least one test:
   - the baseline comparison: 2 fail;
   - the two-known-items minimum: 1;
   - excluding records: 3;
   - refusing several merges: 3;
   - refusing carried work: 2;
   - counting only done items: 3;
   - choosing the comparison by shared paths: 1;
   - whole-name mentions: 1;
   - reading only first-parent merges: 2;
   - reading descriptors at the tip: 2.

### Limitations

- A merge's diff is attributed to the item whose branch it merges. A branch that carries another item's code without making that item done cannot be detected, and the code counts as its own.
- A merge is found only by subject: `Merge <branch>[: title]`, `Merge branch '<branch>'` or the forge's `Merge pull request #N from <owner>/<branch>`. Squash and "Integrate" merges from before the branch convention attribute nothing: a done item delivered that way reads as unknown.
- A round is counted when a review file exists for it, including one interrupted before a verdict. Rounds say how a review went, not why. The report says so and draws no conclusion about models or reviewers.
- `aboveBaseline` compares shares. It is not a significance test, and with a 58% baseline small differences mean little. Rows are ordered by how many items changed them.
- `bearsOn` is a text match on open items' titles and bodies.
- The `latest` workflow's gardening brief and `skills/agent-factory/procedures/garden.md` do not mention the command yet. That guidance is atelier-7wah's, so I left those files alone.

### Questions

- None that blocked the work. One for the lead: should `ts/` get a component descriptor (with `atelier-oz72`/atelier-2463), so this report and diff-scoped checks name it? For now, every change under `ts/` falls in the 93 items under `(no component)`, beside `docs/` and other undescribed paths.

### Round 1

All three findings held. I reproduced each one, fixed it at its cause, and added a regression test in the `round 1 review of atelier-kw1a` block of `patterns.test.ts`. Against the round-1 code all four new tests fail. With the fix, `bun test` gives 187 pass, 1 skip, 0 fail, and the type check passes.

- 1-az74.1: the account now has `unread`, the item records at the base tip that do not read, with file, field and message. The text leads with "Incomplete: ..." when it is not empty. Test: a review whose verdict is broken after its merge is listed, both live and at the re-run's `--at`.
- 1-az74.2: `carriedBy` reads each changed item record with `parseItem` at the merge and at its first parent, so `status: approved`, `"approved"` and `'approved'` give the same attribution (t-j and t-k both unattributed). A changed record that does not read at the merge now leaves the carrying item unattributed, with that reason, instead of being ignored.
- 1-az74.3: the re-run reproduces what is read from the base, and the docs now say only that. Each `bearsOn` entry names where it was read (`from`: `base` or the unmerged branch) and the `commit`. The text marks a branch suggestion as `<id> (on <branch> at <commit>)` and says such suggestions are live. Test: an open item on unmerged `backlog/garden` is named with its branch and tip, and the `--at` re-run gives the same account apart from that live suggestion.

Controls, with each guard removed in turn: not reporting unread records fails 1 test, ignoring an unreadable carried record fails 1, reading the status with the old line regex fails 2, and calling every suggestion `base` fails 1. The ten earlier controls still fail 1 to 4 tests each.

Real history at `a0d991ea9` reads as before: 141 done, 136 attributed, 5 unknown, nothing unread, baseline 79 of 136. On the current master `36a6e47d0`, the live suggestions come from `base`, `atelier-7wah` and `atelier-kw1a`, each labelled.

### Responses

- 1-az74.1: fixed in 1db2794395aac57e7bf7f6dbdc025a854c0414a5
- 1-az74.2: fixed in 1db2794395aac57e7bf7f6dbdc025a854c0414a5
- 1-az74.3: fixed in 1db2794395aac57e7bf7f6dbdc025a854c0414a5
