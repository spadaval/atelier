---
schema: atelier.review
schema_version: 3
round: 2
commit: 9b96ac1e1f5592d8a9151a8ccbdf77370e90cb94
reviewers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3A7063a21f-eddc-4343-8ddf-e6b846deb296
model: null
verdict: approve
created_at: 2026-12-20T02:23:54.905Z
---

## Summary

Reviewed round-2 changes (`784950dd26e1...9b96ac1e1f55`) and the full diff (`master...9b96ac1e1f5592d8a9151a8ccbdf77370e90cb94`) across implementation, tests, synthetic fixtures/exercises, client contract types, and docs against `.atelier/missions/atelier-23pi/decisions.md` and `atelier-dqn4` acceptance criteria.

Verified on Linux x64 using synthetic fixtures only (no private repositories, real credentials, installed config, or remote services):
- `bun test packages/desk/test/private-notes.test.ts packages/desk/test/config.test.ts packages/desk/test/contract.test.ts packages/desk/test/library.test.ts packages/desk/test/desk.test.ts packages/core/test/private-notes.test.ts packages/core/test/library.test.ts packages/cli/test/dogfood.test.ts`: 109 pass, 0 fail (3,111 assertions).
- `bun examples/private-notes/desk.ts` with `PATH` restricted to `bun`, `git`, `/usr/bin`, and `/bin` (no `rg` required): passed (30 real loopback HTTP requests, 2 private roots, 2 hits, 8 files, 461 bytes, complete coverage, 2 shared controls, revocation verified, fake data removed).
- `bun examples/private-notes/run.ts`: passed (1,200-file corpus, 6,291,636 bytes, bounded and wide partial checks intact).
- `bun run typecheck` (`ts/`), `pnpm typecheck` (`desk/`), `atelier check`, `git diff --check master...9b96ac1e1f5592d8a9151a8ccbdf77370e90cb94`, and `scripts/ci-jobs.sh`: all passed.
- Direct TCP loopback probes against `serveDesk` verified `404 {"error":"unavailable"}` with `no-store` and no CORS on fragments, empty/parameterized queries, and invalid Host ports, and `400`/`404` refusals on malformed Host userinfo and subpaths. Note on Bun runtime behavior: `Bun.serve` strips the authority from HTTP/1.1 absolute-form request-targets (`POST http://user:pass@127.0.0.1:<port>/api/private-notes`) before constructing `Request.url` from `Host` + path, so handler-level URL credential checks operate on `Request.url` as exposed by the runtime (verified via `Desk.handle` tests).
- Also verified that deferred round-1 finding `1-s3gu.3` was addressed: `privateNotesSupported()` is shared between `ts/packages/core/src/private-notes-fs.ts` and `ts/packages/desk/src/private-notes.ts:132`, so unsupported platforms return `404 {"error":"unavailable"}` before body parsing (covered by `ts/packages/desk/test/private-notes.test.ts:260`).

Could not check native macOS, Linux ARM64, privileged bind mounts, or public sockets directly (simulated at trust boundaries only).

## Finding 1: Important: Repeatable HTTP exercise and test suite fail without ripgrep and skip second-root Library checks
Recommendation: fix now
Was: 1-s3gu.1
Response: fixed in 608900e012aa0f7393bd91f3bb9f54f0da98a722
Now: fixed

Verified in `ts/examples/private-notes/desk.ts:52-77` and `docs/architecture/private-notes.md:25-27`: `rg` was replaced with `git ls-files --cached --others --exclude-standard -- '*.md'` and a single-pass `git grep --untracked --exclude-standard -l -F` checking both the committed control and omission of the ignored draft in both roots; Library `backlinks`, `open`, and `follow` checks now run against both `kite` and `notes` using each root's own `HEAD` commit; and `bun examples/private-notes/desk.ts` plus `bun test` passed without `rg` on `PATH`.

## Finding 2: Important: URLs carrying credentials (userinfo) are accepted on POST /api/private-notes
Recommendation: fix now
Was: 1-s3gu.2
Response: fixed in 608900e012aa0f7393bd91f3bb9f54f0da98a722
Now: fixed

Verified in `ts/packages/desk/src/private-notes.ts:139-140` and `ts/packages/desk/test/private-notes.test.ts:222-225`: non-empty `url.username` or `url.password`, non-exact `url.pathname`, and `[?#]` in `url.href` are all rejected with `404 {"error":"unavailable"}` before reading the request body.
