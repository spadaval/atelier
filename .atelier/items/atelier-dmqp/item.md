---
schema: atelier.item
schema_version: 3
id: atelier-dmqp
title: Remove the client fallbacks for the Rust Desk and test Desk, T3 and Pi against the Bun service alone
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-43ls
implementers:
- thread:delegated-task:command%3Amcp%3A829a2ea2-96d4-4a45-95ec-3cefb4c79f67%3Adelegate-task%3Ac402dfcc-ba27-4f9d-8d53-fc20c01edea8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.700282537Z
---

## Goal

The Desk's app, the T3 Code extension and Pi's extension read only the Bun Desk service and CLI, so their code stops carrying a second path for the Rust backend.

## Done when

- [x] Each fallback listed in atelier-uzmq's Report, in `pi-extension/README.md` and in `desk/src/served.ts` is removed, and the fields it guessed are required in `desk/src/api/`. `desk/src/api/` is owned by `ts/packages/desk` (no longer generated from `crates/atelier-desk`), and a test fails when the service's responses and those types disagree.
- [x] The Desk service's stated differences from Rust (times end in `Z`, item `ready` is null, `passed_over` is empty, mission history `action` is the subject's first word, `can_stop`) are each closed or listed in `docs/product/desk.md` as intended, with the reason.
- [x] CI's `extension` job runs the T3 Code extension's tests against the Bun `atelier-desk` alone and builds no Rust. Pi's extension calls `atelier status --json` and its tests pass against the Bun build.
- [x] The Desk's stop action and the T3 Code extension are exercised end to end against the Bun service on a disposable repository, and the result is in the Report.

## Scope

`desk/`, `t3-extension/`, `pi-extension/`, `ts/packages/desk` and the CI jobs that test them. Deleting the Desk's T3-only pages stays with atelier-yy4j.

## Report

The Desk app, the T3 Code extension and Pi's extension now read only the Bun
Desk service and CLI. Built from this commit, they need the Bun
`atelier-desk` and `atelier`, so they ship with the cutover, not before.

### Evidence per line

- Fallbacks removed, fields required. `desk/src/served.ts` is deleted, and
  every field it made optional is required in `desk/src/api/`: an item row's
  `started`, `waits_on_human`, `ended`, `next` (with `unmet`), `decisions`
  and `proposal`; a mission row's `begun`; a plan standing's `head`,
  `go_ahead` and `requirements`; a mission page's `can_authorize` and an
  item page's `can_answer`. `ActionRequest` is now the union of stop,
  authorize and answer. The ts-rs "generated" header is gone from every
  file, `crates/atelier-desk/tests/types.rs` (the ts-rs export check) is
  deleted, and `ts/packages/desk/src/api.ts` re-exports the types with a
  note that the service owns them. `ts/packages/desk/test/contract.test.ts`
  builds a fixture repository and reads every route the clients call,
  then posts an action core refuses (with its `conditions`), a stop that is
  done, a refused stop, a malformed action and a started session, and reads
  a pull request's checks and a thread from a T3 Code stand-in. It writes each
  JSON answer as a literal of its declared type and type-checks it with
  `tsc`; a control test shows an extra field, a missing field and a
  wrong-typed field each fail. It found a real disagreement:
  `InMotion.age_seconds` was declared `bigint`, while the service sends a
  number, hidden by an `as unknown as bigint` cast in `server.ts`. Both are
  fixed. Review round 1 found a second: a refusal by core carried
  `conditions`, which `ActionResponse` did not declare. It is now declared,
  always sent (empty when the Desk refused before core ran) and served in
  the API's `Condition` shape rather than core's whole value; the contract
  test fails without the declaration.
- Differences, closed or kept. `docs/product/desk.md` has a new section,
  "Where the TypeScript service differs", and `ts/README.md`'s list matches
  it.
  - Item `ready` is null: closed. Core's `Item` now reads `ready` (by, at)
    from the record, and the item page serves it; the contract test checks
    an item with one.
  - Times end in `Z`: kept. Both forms are RFC 3339 UTC, core writes `Z` in
    every record, and both clients read times only through `Date`.
  - `can_stop` true for an agreed mission: kept. The Desk writes the drop
    on `backlog/drop-<id>` (atelier-c63p), where the Rust service could only
    give commands. "Stopping a mission" in the same doc, which still said
    the Desk offered no stop for an agreed mission, is corrected.
  - Mission history `action` is the subject's first word, and
    `passed_over` is empty: kept. Core reads history from commit subjects
    and skips an unreadable version without naming it. No client reads
    `/api/missions/{id}/history`.
  - Not in the stated list but listed: an item review's post-approval
    comparison (`changed_since` and the rest) is not made, so the Desk's item
    page shows no "branch changes since approval". Whether to port it is
    atelier-b5ms's call.
- CI. The `extension` job no longer installs a Rust toolchain or runs
  cargo: it runs `bun install` and `bun scripts/build.ts atelier-desk` in
  `ts/`, builds the Desk app and the extension, and runs
  `t3-extension/run-tests.mjs` once against `ts/dist/atelier-desk`.
  `scripts/t3-extension-release.test.sh` now fails a Bun Desk change
  instead of a Rust one, and a new case checks a Rust Desk change no longer
  counts as testing the extension.
  `scripts/ci-jobs.sh` no longer routes Rust paths to `extension` or
  `desk/src/api/` to Rust; `scripts/ci-jobs.test.sh` and the CASES in
  `crates/atelier-cli/tests/dogfood_components.rs` match, and the three
  component descriptors drop the paths that coupled them. Pi's extension
  reads only `atelier status --json` (`standingFromText`, `roleFromStatus`,
  `ledMissionFromStatus` and the `source` field are gone); without an
  orientation the thread has no standing and only the text is shown. Its
  17 tests pass, including a new one against the built
  `ts/dist/atelier` on a scratch repository; CI's `ts` job builds it before
  running them.
- End to end. `desk/live/action-is-a-record.ts`, defaulting now to
  `ts/dist/atelier` and `ts/dist/atelier-desk`, proposed a mission on a
  scratch copy with a bare origin, stopped it from the mission page in
  headless Chromium on its own `atelier-desk`, and ran the Bun
  `atelier drop` as the human in a second clone. Result: one commit each,
  same message ("Drop <id>"), same changed path, the mission record equal,
  the pull request closed with the caller and reason, the page reloaded as
  "Stopped" with no Stop button and no page or console errors. With
  `--differ` it reported one difference and exited 1. The T3 Code
  extension's whole suite (`run-tests.mjs`: components, extension,
  fixture-desk, home, mission, thread, update) passed against the Bun
  `atelier-desk` on its scratch fixture repositories; `thread-b scanned`
  did not time out.

### Fallbacks removed

- Desk app: its own stage predicates (`isStarted`, `begun`, the started
  statuses), the needs-human guess for "waiting on you", the merge rule
  guessed from repository settings (now one `MERGE_RULE`), the
  `cannot_start` text and branch-name guesses, "done" read from status
  instead of `ended`, and go-ahead fields checked before use.
- T3 extension: the same predicates in `home/model.ts` and
  `mission/model.ts`, `endingsServed` and `doneWord` (it says "Done" now),
  and the start note's text fallback.
- Pi: the status-text readers above.

### Checks run here

`bun run typecheck` and `bun test` in `ts/` (604 pass, 5 skip),
`bun test/controls.ts` (all 85 guards caught); Desk `pnpm typecheck`,
`pnpm test` (84), `pnpm build`, `pnpm e2e` (140); T3 `pnpm typecheck`,
`pnpm build`, `run-tests.mjs`; Pi `node --test test.mjs` (17);
`scripts/ci-jobs.test.sh`. No cargo here: `dogfood_components.rs` was only
formatted with rustfmt, and CI runs it.

### Limitations

- `ts/packages/cli/test/integration.test.ts` imported Pi's removed text
  readers, so I removed those assertions; it is outside this item's scope
  and in atelier-b5ms's area.
- The Rust `crates/atelier-desk` still compiles but no longer matches
  `desk/src/api/`; the clients refuse its answers' missing fields at type
  level only, not at run time.
- `docs/architecture/desk.md` still describes running the Rust crate.

### For atelier-zsqd

`crates/atelier-desk/tests/types.rs` is gone, but `ts-rs` and the
`export_types` derives in `crates/atelier-desk/src/api.rs` remain. The
`desk/` and `t3-extension/` descriptors, `scripts/ci-jobs.sh` and
`dogfood_components.rs` no longer tie them to the Rust desk crate, so
removing it needs only its own descriptor, its CASES and the Rust jobs.

### For atelier-k2if

A Desk app or T3 extension built from this commit shows no stages or
go-ahead against the Rust `atelier-desk`, and Pi shows no standing with the
Rust `atelier` 0.10.0. Install the Bun `atelier` and `atelier-desk` before
or with them.

### Responses

- 1-jdzx.1: fixed in b171a3f05d5ce6a46833d58fd3a5008368120612
- 1-jdzx.2: fixed in b171a3f05d5ce6a46833d58fd3a5008368120612
