---
schema: atelier.item
schema_version: 3
id: atelier-wee0
title: Port component-scoped merge checks to the new CLI as the Rust tool behaves now
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Afaa09e0b-8b0c-4c35-ab54-e99df657654c%3Adelegate-task%3A368e8b1c-5611-48de-ac75-9112871ac072
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:51:58.437152039Z
---

## Goal

A repository with `components = true` gets the same diff-scoped merge checks from the new CLI as from the Rust tool, so the Rust workspace can be removed without losing them.

## Done when

- [ ] `ts/packages/delivery` reads `atelier-component.toml` descriptors, selects components by the merged diff and their `watch` globs, validates the merged tree's descriptors on every merge, and runs each selected component's setup and checks, as the Rust tool does now. The Rust tests in `crates/atelier-core/src/components` are ported and pass.
- [ ] Descriptors and the setting come from the base resolved by core, so a branch cannot drop or relax a check that judges it by editing a descriptor. A component the branch moves, renames or deletes behaves as it does today and is reported; atelier-w3cd is not decided here.
- [ ] Each refusal has a control that fails when its guard is removed. `ts/README.md` records the behaviour and each intended difference from the Rust tool.

## Scope

`ts/packages/delivery`'s check selection and its tests. This repository keeps `components` off (atelier-oz72 is a human's). Split out of atelier-szn3.
