---
schema: atelier.item
schema_version: 3
id: atelier-pm0z
title: Update skills/agent-factory from Done when to Ready for review after 0.12.0 host install
status: open
mission: atelier-crnm
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:41:21.839597783Z
---

## Goal

Use the checklist name the installed Bun tool writes. The home installation
has read both headings since 0.13.0. The separate older work installation
keeps its own matching set until atelier-7w9s. This item no longer depends
on the dropped installation item atelier-en75.

## Ready for review

- [ ] Live Agent Factory roles and procedures use `Ready for review` for new work. Preserve legacy `Done when` examples only where their purpose is explicit. Check planner, lead, implementer, reviewer, garden and backlog together.
- [ ] A built Bun CLI serves the corrected default documents, writes the current heading and still accepts an old record. Run `evals/agent-factory/test.sh` with that binary and `atelier check`. Keep historical replay inputs intact.
- [ ] Verify that the installed reader supports this change before editing a linked source. No new reviewer advice or changes to the decision scales.

## Scope

Terminology and fixtures only. Leave discovery and command changes to
atelier-zmho. No deployment or record rewrite.
