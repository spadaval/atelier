---
schema: atelier.item
schema_version: 3
id: atelier-7w9s
title: Convert the work host with the cutover runbook
status: ready
mission: null
labels:
- needs-human
- redesign
- loose_end
priority: medium
blocked_by:
- atelier-52g7
implementers: []
ready:
  by: conversion
  at: 2026-11-10T00:56:12.036820453Z
trivial: null
caused_by: null
created_at: 2026-11-10T00:56:12.036820453Z
---

## Goal

Move Sumeet's work host, which agents on this host cannot reach, onto the new binary, skill and records.

## Done when

- [ ] Sumeet ran the runbook there and `atelier check` passes in each repository on that host.

## Context

The runbook is `scripts/cutover/README.md`, run with `scripts/cutover/cutover.sh adopt`; `docs/design.md`'s Transition section describes it. atelier-52g7 makes the kit list the docs and scripts that still name removed commands, and comes first. Until this is done the work host keeps the old binary, skill and records, which still work together.

## After the cutover (2026-12-12)

Facts for whoever decides this; nothing here is decided. Since atelier-zsqd, `master` holds no Rust source: the last commit with `crates/` is 694df136d. The cutover kit is still in `scripts/cutover/` on `master`, but it builds and installs the Rust tool, and its README says to run it from a checkout of 694df136d. Which tool a converted host gets, the Rust one from that commit or the Bun one from `ts/`, is for atelier-k2if and the human.
