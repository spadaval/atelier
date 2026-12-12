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

Keep the human view of decisions and progress working on the same model as the CLI. This item is the first slice: a read-only Desk service in TypeScript and Effect on `@atelier/core`, which the existing Desk app and T3 extension use unchanged. The other slices are atelier-78a5 (T3 Code threads, sessions and news), atelier-c63p (human actions, record half), atelier-femt (the stop's forge half) and atelier-uzmq (client corrections). Pi and the `status --json` pointers are a separate item, filed by the lead.

## Done when

- [ ] A TypeScript and Effect Desk service (`ts/packages/desk`, built as `ts/dist/atelier-desk-next`) reads the Rust service's configuration file and serves every GET route the Desk app and the T3 extension call, in the shapes of `desk/src/api/`, from `@atelier/core`. It keeps the Host check, the app's files and the embedded mode, so the pages installed clients need are still served until atelier-yy4j is resolved. It reports T3 Code as unavailable, and refuses `POST /api/action` and `POST /api/sessions` with a message naming atelier-c63p and atelier-78a5.
- [ ] Contract tests on real Git fixtures cover the project, mission, item, review and decision views: proposed records on branches, a record that does not read, a repository that does not open, and refs that move between two requests, with the response rebuilt and no restart.
- [ ] The T3 extension's test suite passes against the new service in CI (`ATELIER_DESK`), beside its run against the Rust service. The Desk app's tests still pass.
- [ ] `ts/README.md` and `docs/architecture/desk.md` say how to run the replacement, which configuration keys it reads and which it ignores for now, how it keeps a request's values off command lines, and that it acts as the configured caller with no sign-in, as the Rust service does.

## Scope

Reading only. The Rust service stays installed and in CI until atelier-k2if. No change to the Desk app or the extension. Coordinate shared files (core's exports, `ts/package.json`, `bun.lock`, CI) with atelier-2463 by keeping edits small and additive.
