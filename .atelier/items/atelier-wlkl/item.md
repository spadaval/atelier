---
schema: atelier.item
schema_version: 3
id: atelier-wlkl
title: Reconcile the backlog's Rust-era items against the Bun tool
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-zsqd
implementers:
- thread:delegated-task:command%3Amcp%3A17f15309-f232-46d5-b344-eaf49b03b1c6%3Adelegate-task%3Ac119c7ee-d990-4d18-91c4-696ba754fa58
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:37.044731866Z
---

## Goal

The backlog says what is still true after the cutover: no open item asks for work in removed Rust code without saying what it means for the Bun tool.

## Done when

- [ ] Each open item that names `crates/`, Cargo or a Rust-only behaviour is updated to the Bun tool, kept with a note, or dropped only where the Bun tool is shown to have done it or made it obsolete, as decisions.md describes. Human decisions and needs-human labels are kept.
- [ ] atelier-w3cd's open decision on component policy and atelier-pv58's pin are kept, with the facts the cutover changed added.
- [ ] The Report lists every item touched and what was done to it.

## Scope

Records only, on backlog branches. No code.
