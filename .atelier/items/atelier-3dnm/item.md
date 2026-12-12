---
schema: atelier.item
schema_version: 3
id: atelier-3dnm
title: Have Pi read identity and role from structured status, and carry guidance pointers in status --json
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8774df84-6084-4c73-b8c5-69477ab862ff%3Adelegate-task%3A42edc8ed-beba-4cc8-a2dc-80dab901d96e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:25.953770543Z
---

## Goal

Pi and other JSON clients take a thread's identity, role and next guidance from the model's structured output instead of parsing prose or branch names.

## Done when

- [ ] `atelier-next status --json` carries the guidance pointers the text output prints, as runnable commands, and the orientation version is bumped.
- [ ] The Pi extension reads identity, role and the item a branch belongs to from structured status. A configured branch prefix no longer breaks its lookup, and the reviewer tool restriction no longer depends on the first role word found in prose. It keeps its local draft checklist.
- [ ] Pi keeps working against the installed Rust tracker's output until cutover, and its Report lists each fallback for atelier-k2if to remove. Tests cover both, with a control that fails when the structured path is removed.

## Scope

`pi-extension/`, the CLI's JSON output and the orientation. From the architectural checkpoint of 2026-12-12; split out of atelier-9gat.
