---
schema: atelier.item
schema_version: 3
id: atelier-fgsm
title: Run the TypeScript check when the shared Desk action types change
status: dropped
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T10:13:59.958601741Z
---

## Goal

A change to the shared Desk action types runs the TypeScript service's
check, so the app and service cannot silently disagree about their API.
Atelier-c63p adds an import of `desk/src/lib/goAhead.ts` to
`ts/packages/desk/src/api.ts`. CI's TypeScript job currently follows the
`rust` route, which excludes that shared file. An edit confined to it runs
the app and extension jobs but skips the service's typecheck. The current
item's Report acknowledges this gap; review 1-bdex.3 defers it here.

## Done when

- [ ] A change confined to `desk/src/lib/goAhead.ts` selects CI's TypeScript
  job, including the service's `bun run typecheck`.
- [ ] A routing test proves that case and preserves the existing app,
  generated API and TypeScript source cases.
- [ ] Component descriptors and their CI consistency tests agree with the
  resulting dependencies and routing.

## Scope

CI routing, its tests and the matching dependency metadata. Keep the
handwritten TypeScript action types compatible with the Rust service's
generated API files; no runtime migration is needed.

## Report

Dropped: Obsolete in the Bun tool: ts/packages/desk imports only desk/src/api/, not desk/src/lib/goAhead.ts, and scripts/ci-jobs.sh sends any change to desk/src/api/ to the ts job; the rust route it fell on is gone.
