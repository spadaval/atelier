---
schema: atelier.item
schema_version: 3
id: atelier-9gat
title: Run Desk on the shared TypeScript model and preserve T3 integration
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8774df84-6084-4c73-b8c5-69477ab862ff%3Adelegate-task%3A083ed789-4269-4466-8496-979336ebd943
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:38.268091834Z
---

## Goal

Keep the human view of decisions and progress working on the same model as the CLI.

## Done when

- [ ] Replace the Rust Desk service with TypeScript and Effect using the common model. Verify project, mission, item, review and decision views against real Git fixtures, including invalid and changing data.
- [ ] Preserve supported human actions, T3 integration and the existing clients. Test authority and failure cases and exercise the Desk and extension on the new backend.
- [ ] Document how to run the replacement. Account for existing service configuration, privacy and session handling.
- [ ] Test a stop request through to record and forge state, human questions and unresolved decisions. Preserve the pages needed by installed clients until atelier-yy4j is resolved.
- [ ] Desk, the T3 extension and Pi take plan standing, next actions, how an item ended, proposals and branch ownership from the shared model (atelier-vl73) instead of deriving them. Desk no longer says a plan proceeds without the human's go-ahead, T3 says merged only where a merge is established, a proposal on a backlog branch shows its reason, and Pi reads identity and role from structured output.

## Scope

Keep a working client while switching servers. Coordinate client contracts with the lead.
