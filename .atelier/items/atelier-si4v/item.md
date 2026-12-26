---
schema: atelier.item
schema_version: 3
id: atelier-si4v
title: Bring docs/product.md and docs/design.md to the Bun build once hosts run it
status: open
mission: null
labels: []
priority: medium
blocked_by:
- atelier-en75
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T21:25:49.994977339Z
---

## Goal

A reader of `docs/product.md` and `docs/design.md` learns what the tool in this tree does. Both were written for the Rust tool the hosts still run, and atelier-rd78 only scoped that: each now says its command, merge and log sections describe the Rust 0.10.0 tool and that `docs/rust-differences.md` wins where they disagree, and `product.md` marks the forms the Bun build refuses (`merge --trivial`, `log --component`). `design.md` still describes Rust crates, `--trivial`, `log --summary`, `--since`, `--until` and `log --component` throughout, and `product.md` still describes behaviours the Bun build dropped, such as the post-approval notice in `show` and `merge`. Once hosts run the Bun build there is no reason left to describe the Rust one.

## Done when

- [ ] `docs/product.md` describes the Bun build's commands, merge and components, with no command form the built `atelier` refuses, and its exception for the Rust tool is gone.
- [ ] `docs/design.md` describes the Bun build's design outside "Workspace and crates", which stays as history, and its second exception is gone.
- [ ] `docs/rust-differences.md` remains the one list of what changed from the Rust tool, and both pages link it instead of repeating it.

## Scope

`docs/product.md`, `docs/design.md` and the links to them. No change to the tool. Start only after the hosts have installed the Bun build (atelier-en75).

## No longer blocked (2026-12-26)

The home host, whose installed tool these pages describe, runs the Bun
0.13.0 since 2026-12-24, and astromech's CI builds 0.13.0. The work host has
not been through the cutover: it keeps its older tool, skill and records
until atelier-7w9s converts it, so it does not hold this back.
