---
schema: atelier.review
schema_version: 3
round: 1
commit: 784950dd26e1331b5ec5248b8ccdb4ad30057c53
reviewers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3A96156940-d6bc-4193-8e25-7500dec9484e
model: null
verdict: changes
created_at: 2026-12-20T02:13:36.209Z
---

## Summary

Reviewed `master...784950dd26e1331b5ec5248b8ccdb4ad30057c53` (15 files, +916/-12) against `.atelier/missions/atelier-23pi/decisions.md` and `atelier-dqn4` acceptance criteria. Audited `ts/packages/desk/src/private-notes.ts`, `ts/packages/desk/src/config.ts`, `ts/packages/desk/src/server.ts`, `ts/packages/desk/src/api.ts`, `desk/src/api/PrivateNotes.ts`, `ts/examples/private-notes/{fixture,desk}.ts`, docs, and tests, alongside `ts/packages/core/src/private-notes{,-fs}.ts`.

Executed isolated synthetic verification on Linux x64 (no real keys, private repositories, live services, builds, or network remotes):
- `bun test packages/desk/test/private-notes.test.ts packages/desk/test/config.test.ts packages/desk/test/contract.test.ts packages/desk/test/library.test.ts packages/core/test/private-notes.test.ts packages/core/test/library.test.ts`: 74 pass, 1 fail (`private-notes.test.ts` failed in `privateDeskTrial()` with `ENOENT` spawning `rg`).
- `bun test packages/desk/test/desk.test.ts packages/cli/test/dogfood.test.ts`: 34 pass, 0 fail.
- `bun examples/private-notes/run.ts`: passed (1,201 files, 6,291,636 bytes, bounded/wide partial checks intact).
- `bun run typecheck` (`ts/`), `pnpm typecheck` (`desk/`), `atelier check`, `git diff --check`, and `scripts/ci-jobs.sh`: all passed.
- Isolated synthetic HTTP/TCP probes against `serveDesk` verified exact 8 KiB body and 32 KiB grant bounds, query/hash rejection, grant/key isolation across two roots, and uncovered URL-credential acceptance and unsupported-platform framing behavior below.
- Could not check native macOS, Linux ARM64, privileged bind mounts, or public sockets directly (simulated at trust boundaries only).

Core grant pinning, constant-time fingerprint verification before root pinning, held-root pre/post authorization callbacks without reading workspace key bytes, physical root/grant alias rejection, single-slot concurrency with revocation precedence, no-store/no-CORS headers, config isolation, and client types otherwise match the contract.

## Size

- **Complexity:** medium — adds a self-contained HTTP authorization and transport layer over the existing core private-notes reader, plus synthetic fixtures, tests, client types, and owner docs.
- **Value:** high — delivers the separate loopback proof transport required by mission `atelier-23pi`.
- **Risk of merging it:** high — this is a local security boundary guarding private notes, and a broken test in `bun test` plus a URL-credential gate gap should be fixed before merge.

## Finding 1: Important: Repeatable HTTP exercise and test suite fail without ripgrep and skip second-root Library checks

Recommendation: fix now

`ts/examples/private-notes/desk.ts:52` unconditionally executes `Bun.spawnSync(["rg", "--files", "-g", "*.md"], ...)`, and `ts/packages/desk/test/private-notes.test.ts:35` calls `privateDeskTrial()`. On a Linux host without `rg` in `$PATH` (reproduced here), both `bun examples/private-notes/desk.ts` and `bun test packages/desk/test/private-notes.test.ts` fail immediately with `ENOENT: Executable not found in $PATH: "rg"`. Neither `ts/` nor `.github/workflows/ci.yml` declares or installs `ripgrep`.

In the same loop (`ts/examples/private-notes/desk.ts:54-59`):
- `git grep "committed control anchor"` checks only the visible control and never asserts that ordinary Git search omits the ignored draft (`query` / `Ignored/Draft.md`).
- The shared Library `backlinks`, `open`, and `follow` probes hardcode `atelier://kite/...` and `f.radio` on both iterations instead of also checking the second repository (`atelier://notes/...` and `f.notes`).

Use portable Git-aware discovery and search (`git ls-files --cached --others --exclude-standard -- '*.md'` and `git grep` asserting non-match on the ignored draft phrase, running `rg` only if `Bun.which("rg")` is present), check both `kite` and `notes` Library keys/commits in the loop, and align the note in `docs/architecture/private-notes.md:25-26`.

## Finding 2: Important: URLs carrying credentials (userinfo) are accepted on POST /api/private-notes

Recommendation: fix now

`.atelier/missions/atelier-23pi/decisions.md` specifies "no credentials in URLs" (and the item brief specifies no secrets in a URL). In `ts/packages/desk/src/private-notes.ts:137-139`:

```ts
const url = URL.parse(request.url)
const own = url && /^https?:$/.test(url.protocol) ? URL.parse(`${url.protocol}//${host[0]}`) : null
if (!url || !own || own.host !== url.host || url.href.includes("?") || url.hash || request.method !== "POST") return denied()
```

Because `URL.host` omits `username` and `password`, `own.host === url.host` passes even when the request URL contains userinfo. Reproduced both directly against `Desk.handle` and over a real loopback TCP socket to `serveDesk`: sending `POST http://secret:key@127.0.0.1:<port>/api/private-notes HTTP/1.1` with a matching `Host` header returned `200 OK` with private note hits instead of `404 {"error":"unavailable"}`.

Reject non-empty `url.username` or `url.password` (and verify `url.pathname === "/api/private-notes"` defensively) before reading the request body, and cover it in `ts/packages/desk/test/private-notes.test.ts`.

## Finding 3: Useful: Unsupported platforms return 400 invalid on malformed framing instead of 404 unavailable

Recommendation: defer
Dropped by mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2: Already fixed in 608900e01. An unsupported platform refuses the request before Desk parses its body.

`ts/packages/desk/src/private-notes.ts:132` checks `!config.privateNotesFile` before parsing the request body, but defers the Linux capability check (`process.platform === "linux"` and `O_NOFOLLOW`/`O_DIRECTORY`) until `pinPrivateFile()` runs after `body(request)`. When `private_notes_file` is configured on an unsupported platform (simulated with `process.platform = "darwin"`), valid JSON returns `404 {"error":"unavailable"}`, but malformed framing (`Content-Type: text/plain` or body `{`) returns `400 {"error":"invalid"}`. Checking platform/handle support alongside `!config.privateNotesFile` at line 132 would make an unsupported private reader fail identically to a disabled one without reading the body.
