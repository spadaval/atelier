---
schema: atelier.item
schema_version: 3
id: atelier-pv58
title: Move astromech's ATELIER_REV pin before astromech files its next item
status: done
mission: null
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-22T18:33:36.796809892Z
---

## Goal

astromech's CI installs Atelier at a pinned commit: `ATELIER_REV:
24a00e836b7bd6cedbda3d6bd1b1ab2d60650896` (v0.7.0) in its
`.github/workflows/atelier.yml`, and runs `atelier check` on every pull
request and push to `main`. That commit's `Status` has no `open`, and
commits before `0.12.0` (`3066eb0ba`) also reject `## Ready for review`
headings written by `atelier 0.12.0`. Since `atelier-v06d` merged
(`3f97eaae8`) and `atelier-kdnh` (`0.12.0`, `3066eb0ba`) landed, the first
item filed in astromech will fail its `atelier check` job unless the pin
reaches `0.12.0` (`3066eb0ba`) or later. The other repositories' workflows
run no `atelier check`. astromech held no open item when this was filed.
The work belongs in astromech, on a branch and pull request there.

## Done when

- [ ] astromech's `ATELIER_REV` names a commit of Atelier's `master` at or
  after `3066eb0ba` (`0.12.0`), and its `atelier check` job passes on a pull
  request that holds an open item written with `## Ready for review`.

## Scope

astromech's `.github/workflows/atelier.yml`, changed by astromech's own
process. Move the pin in the same pull request as the first open record,
or before it. Nothing in this repository.

## After the cutover (2026-12-12)

Facts for whoever decides this; nothing here is decided. astromech's workflow installs Atelier with `cargo install --git` at `ATELIER_REV`. Since atelier-zsqd, `master` holds no Rust source, so a pin to a `master` commit after 694df136d (the last commit with `crates/`) has nothing for `cargo install` to build. A pin that keeps the Rust install must lie between `3066eb0ba` and 694df136d, which holds `3066eb0ba`; a later pin needs the workflow changed to install the Bun tool from `ts/` (`bun scripts/install.ts`). The Done when line's "at or after `3066eb0ba`" should read with that limit.

## No longer waits on a person (2026-12-24, atelier-6bt0)

Any agent may do this in an astromech checkout. Moving a CI pin is a commit a revert undoes.

## Report

Done in astromech by 5beb369c and 41d929eb (2026-12-25). ATELIER_REV there is c035faa61, the 0.13.0 Bun build, which holds 3066eb0ba and is on Atelier's master. The 'atelier check' job passed on main at 479f3a7cb (2026-12-26), whose records include open items written with '## Ready for review' (astromech-49n8, 4y4n, fui4). That evidence is a push run and not a pull request run: astromech has opened no pull request since the pin moved, and the workflow runs the same job for both.
