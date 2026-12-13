---
schema: atelier.item
schema_version: 3
id: atelier-19s9
title: Compare engineering handoffs on the rewrite and a grouped delivery
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by:
- atelier-u3i8
implementers:
- thread:delegated-task:command%3Amcp%3Aa9791ff6-f066-4de4-9b0f-6f8d44f4e86c%3Adelegate-task%3A03117bfd-0606-4fc9-8957-f62bf80a428d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:03:27.991386849Z
---

## Goal

Find out which engineering policy belongs in the project by replaying real coordination problems on both designs.

## Done when

- [ ] Land a bug record with its fix. Show a failing regression test before the fix and the same test passing afterward. From a fresh clone after a squash, trace the bug to the change, reviewed revision and acceptance rationale using Git alone.
- [ ] The rewrite replay in architecture.md shows the lead the right blockers and reasons after every split. Compare the same events with explicit blockers, derived links and batching.
- [ ] The delivery trial covers competing claims, refusal after an edit, a requested revision and one delivery with distinct results. A fresh clone recovers the review after a squash.
- [ ] Report observed costs, required manual steps and any failure with a repeatable command. Distinguish simulated branch protection from actual forge coverage.

## Scope

Own the Git fixtures and engineering replay. Use the shared runner. No live pushes to trial repositories or new synchronization service.
