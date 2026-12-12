---
schema: atelier.item
schema_version: 3
id: atelier-9gat
title: Run Desk on the shared TypeScript model and preserve T3 integration
status: in_review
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

- [x] A TypeScript and Effect Desk service (`ts/packages/desk`, built as `ts/dist/atelier-desk-next`) reads the Rust service's configuration file and serves every GET route the Desk app and the T3 extension call, in the shapes of `desk/src/api/`, from `@atelier/core`. It keeps the Host check, the app's files and the embedded mode, so the pages installed clients need are still served until atelier-yy4j is resolved. It reports T3 Code as unavailable, and refuses `POST /api/action` and `POST /api/sessions` with a message naming atelier-c63p and atelier-78a5.
- [x] Contract tests on real Git fixtures cover the project, mission, item, review and decision views: proposed records on branches, a record that does not read, a repository that does not open, and refs that move between two requests, with the response rebuilt and no restart.
- [x] The T3 extension's test suite passes against the new service in CI (`ATELIER_DESK`), beside its run against the Rust service. The Desk app's tests still pass.
- [x] `ts/README.md` and `docs/architecture/desk.md` say how to run the replacement, which configuration keys it reads and which it ignores for now, how it keeps a request's values off command lines, and that it acts as the configured caller with no sign-in, as the Rust service does.

## Report

The Desk app and the T3 extension can now read from `atelier-desk-next` on `@atelier/core`. Every reading route answers in `desk/src/api/`'s shapes, and the extension's whole suite passes against it in CI. Commit 712397739 holds the change, merged with master at fd9204561, on PR https://github.com/spadaval/atelier/pull/387.

Evidence, line by line:

1. `ts/packages/desk/src/server.ts` routes every GET route of `docs/architecture/desk.md#routes`. `src/api.ts` re-exports the 108 generated types, so a shape that drifts fails `bun run typecheck`; I confirmed this with a deliberate error. The Host check, `app` and `embed_origins` work as in the Rust service. `POST /api/action` answers 501 naming atelier-c63p, and `POST /api/sessions` answers 501 naming atelier-78a5. Both answer only after the app's header and Origin check. T3 Code reads as unavailable, in the Rust service's words when there is no `[t3]` table.
2. `ts/packages/desk/test/desk.test.ts` builds Git repositories from scratch. It covers the project, mission, item (with its review and findings), inbox and decision views; a mission proposed on a branch; a record that does not read; a repository whose configuration does not open; and a commit plus a new branch between requests, rebuilt with `built` counted and no restart. `test/controls.ts` removes each of 19 guards and fails unless a test catches it. Locally and in CI's `ts` job, all 263 TS tests pass and every guard is caught.
3. CI run 48956556013, `extension` job: "All 7 tests passed" against the Rust `atelier-desk`, then again in the step "The extension's tests against atelier-desk-next" (`ATELIER_DESK`). No file under `desk/` changed, so the Desk app's tests are unaffected. The `desk` job skips for this reason.
4. `ts/README.md`, under The Desk service, covers running it, the keys read and the keys accepted but ignored (`state`, `url`, `[t3]`, `[notify]`), how request values are checked before any command line, the configured caller with no sign-in, and the intended differences. `docs/architecture/desk.md`, under The TypeScript service, points there.

Two changes outside the new package:

- Core reads a plain front-matter scalar as the text written, as serde does, except `schema_version` and `round` (`records.ts` `parseFront`, with a test and its negative control). Before this, the extension fixture's `commit: 0000…` read as the number 0, and every list in the fixture Desk failed. A real commit ID made of digits with one `e` would have failed the same way.
- `scripts/ci-jobs.sh`, its test, `t3-extension/atelier-component.toml` and `dogfood_components.rs` now count `ts/packages/desk`, `ts/packages/core`, `ts/package.json`, `ts/bun.lock` and `ts/.bun-version` as reaching the extension job.

Limitations, all listed in `ts/README.md`:

- Needs-human items read as not startable, as core decides (atelier-vl73), and condition wording is core's.
- Times end in `Z`.
- Item `ready` is null, and there is no post-approval comparison on an item's review.
- A mission history's `action` is the subject's first word, and `passed_over` is empty.
- `can_stop` is false.
- A record that does not read errors the lists and its own page, while the repository's other pages still read.
- Each repository's session is shared across routes while refs stay put. A cold read of this repository takes about one second per route.
- I did not run the extension's Chrome suite or any Rust build locally; CI ran them.

Slices filed: atelier-78a5 (T3 threads, sessions, news), atelier-c63p (actions, record half), atelier-femt (the stop's forge half), atelier-uzmq (client corrections with fallbacks that atelier-k2if removes).

### Responses

- 1-xj8c.1: fixed in 71d671c3cc3d790d6bdb91c8dedcaf733804d33d
- 1-xj8c.2: fixed in 71d671c3cc3d790d6bdb91c8dedcaf733804d33d
- 1-xj8c.3: fixed in 71d671c3cc3d790d6bdb91c8dedcaf733804d33d

## Scope

Reading only. The Rust service stays installed and in CI until atelier-k2if. No change to the Desk app or the extension. Coordinate shared files (core's exports, `ts/package.json`, `bun.lock`, CI) with atelier-2463 by keeping edits small and additive.
