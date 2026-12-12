---
schema: atelier.item
schema_version: 3
id: atelier-gl2y
title: Remove a one-shot publish's private worktree when the clone lives under ~/.cache or ~/.t3/worktrees
status: dropped
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: atelier-gwq5
created_at: 2026-12-04T06:12:30.351903848Z
---

## Goal

A one-shot `atelier publish` removes the private worktree it made, wherever the clone lives. Today, in a clone whose `.git` directory is under `~/.cache` or `~/.t3/worktrees`, every successful one-shot publish leaves its worktree (a full checkout under `.git/atelier-publish-*`) behind. The sweep after the merge refuses it with "protected checkout location" (`protected` in `crates/atelier-cli/src/prune.rs`), a rule meant for T3's worktrees and for caches, not for a worktree publish itself made and owns. The run ends with "Kept private checkout ... Resume cleanup with `atelier publish --resume <branch>`", and that command prints the same line again. `atelier prune --apply` keeps the worktree too, so only `git worktree remove` by hand clears it.

Found in the round 2 review of atelier-gwq5, with a scratch clone under `~/.cache`. The same rule makes five tests in `crates/atelier-cli/tests/publish.rs` fail when `TMPDIR` is under `~/.cache`, because they run with the real `HOME`.

## Done when

- [ ] In a clone under `~/.cache`, a successful one-shot `atelier publish` leaves one worktree in `git worktree list` and prints no "Kept private checkout" line.
- [ ] A worktree that publish does not own is still kept in a protected location, by the sweep and by `atelier prune --apply`.
- [ ] The tests in `crates/atelier-cli/tests/publish.rs` pass with `TMPDIR` under `~/.cache`.

## Scope

The sweep's and `prune`'s protected-location rule for worktrees with publish ownership, in `crates/atelier-cli/src/prune.rs`, and the home directory the publish tests run with.

## Report

Dropped: Obsolete in the Bun tool: publish removes its own private checkout by its ownership record (finalRead in ts/packages/delivery/src/publish.ts) with no location rule, and prune keeps another command's private checkout before its protected-location test (ts/packages/delivery/src/prune.ts).
