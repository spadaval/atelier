---
schema: atelier.item
schema_version: 3
id: atelier-nk2b
title: Bring the CLI's own help and next-step lines in line with advisory plan review and publish
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A248a5de6-acf5-497f-9fff-ffa0373ec386
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T07:04:48.870333571Z
---

## Goal

The binary's own text still states three rules that mission atelier-wrwr
removed, so the help and the docs now disagree. `docs/product.md` says each
word has one meaning in the CLI, its help, the docs and the skill. Found in
the round-1 review of atelier-l95v, whose Report names the first two.

- `atelier submit --help`, and the same line in `atelier --help`, say a
  backlog or mission branch is refused "once 2 rounds of plan review in a
  row split on its plan change" (`crates/atelier-cli/src/main.rs`, the doc
  comment on `Submit`). Nothing refuses on split rounds any more.
- `atelier start --help` says `start` is "The only command that makes a
  branch". `atelier publish <command>` makes one too.
- After a record write on a mission's or a backlog branch, `new`, `set`,
  `respond` and the others print "commit it, then run `atelier submit` and
  `atelier merge` on that branch" (`Guidance::Branch` in
  `crates/atelier-core/src/say.rs`). After a planner answers a plan finding,
  `submit` opens an optional review round that the merge does not need. On a
  backlog branch, `atelier publish` does the commit and the merge in one
  command.

## Done when

- [x] `atelier submit --help` and `atelier --help` no longer say split plan-review rounds refuse a submission.
- [x] `atelier start --help` no longer calls `start` the only command that makes a branch.
- [x] The line a record write prints on a mission's or a backlog branch names the next command that branch needs: no `atelier submit` after a plan answer that already lets the plan merge, and `atelier publish` on a backlog branch.
- [x] A test reads each changed line from the binary's output.

## Scope

`crates/atelier-cli/src/main.rs`, `crates/atelier-core/src/say.rs`, the
tests that pin their text, and any doc that quotes the changed lines.

## Report

Mission record writes now point to `atelier status` after the commit. A binary
test answers the first-round findings, commits the response, and verifies that
status offers `atelier merge`. Backlog writes point to `atelier publish` and
still print the Git command for committing just the listed files. When a write
skips a rule, that commit records the reason before publication.

The root and subcommand help describe branch creation and optional later plan
reviews. Binary tests cover both help views and both branch types.

### Responses

- 1-ki5q.1: fixed in e59f3a5995e75ac365ecdbd8a1eefc084aad0788
