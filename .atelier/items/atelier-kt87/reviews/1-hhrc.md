---
schema: atelier.review
schema_version: 3
round: 1
commit: 19c7e4a8534338c77e27fe1a909becd430f705c3
reviewers:
- thread:delegated-task:command%3Amcp%3A94ca332f-86d5-41aa-8d78-618d9d8920d2%3Adelegate-task%3A50ef0df3-7099-4b65-a327-f1a99209cc11
model: null
verdict: approve
created_at: 2026-12-31T00:26:29.626Z
---

## Summary

- **Complexity:** low. One self-contained test file with no production edits or new shared helpers.
- **Value:** high. Every later deletion in `atelier-w6hj` relies on this baseline to catch unintended changes to the eighteen requests the T3 frontend sends.
- **Risk of merging it:** low. It adds only a test file, so any flaw shows in CI and is cheap to revert or adjust.

I read `git diff master...19c7e4a8534338c77e27fe1a909becd430f705c3`, the full `ts/packages/server/test/frontend-requests.test.ts`, the mission's `architecture.md` and `decisions.md`, and the server code under `ts/packages/server/src/` (`main.ts`, `server.ts`, `fetch.ts`, `news.ts`, `threads.ts`, `read.ts`, `config.ts`) plus `fixture.ts`, `program-fixture.ts` and `t3-stand-in.ts`.

What I verified:

- Only `ts/packages/server/test/frontend-requests.test.ts` and `.atelier/items/atelier-kt87/item.md` changed; no file under `ts/packages/server/src/` changed.
- All 18 requests from `architecture.md` ("What the frontend calls") are sent in order as raw HTTP/1.0 over TCP with `Host`, `Accept: application/json`, and `Connection: close`. Each asserts status 200, a single `Content-Length` equal to the UTF-8 byte length of the body (exercised with non-ASCII characters in titles and docs), and a whole-body `toStrictEqual` match.
- Only `AGE`, `SEEN`, and `BUILT_FROM` are matcher or checkout values; commits, timestamps, `FETCH_HEAD` mtime, and repository path are checked against the fixture itself. I checked Bun's `toStrictEqual` directly with `bun -e` to confirm missing keys (including `false` and `null`), extra keys, and `null` against `expect.any(Number)` or `expect.stringMatching(...)` all fail.
- `StandIn` from `test/t3-stand-in.ts` supplies live and ended threads, so request 14 returns the full thread read, the mission and item pages carry live thread joins, and `t3.reachable` is `true`. Refusals (`/api/nothing` returning 404 and `{ "error": "No such route." }`, plus a missing item) sit in their own `describe` block.
- `can_stop`, `can_answer`, and both news `link` fields each sit on standalone lines marked for removal in `atelier-ey7h`.
- Direct-read CORS behavior (`access-control-allow-origin`) is checked across all 18 requests using the second configured origin (`https://t3.example`), avoiding the server's no-Origin fallback to `t3code://app`, and matches `integrationRead` in `server.ts` (13 allowed, 5 without the header).
- The file spawns `main.ts` in a child process tethered to stdin, uses only kept configuration keys and a `127.0.0.1:0` listener, and imports nothing from `act.ts`, `sessions.ts`, `library.ts`, `private-notes.ts`, or `desk/`. Temporary directories (`frontend-requests-*`, `atelier-fixture-*`, `-origin.git`, `t3-stand-in-*`) were cleaned up after each passing run.
- Ran in `ts/`: `bun run typecheck`, `bun test packages/server/test/frontend-requests.test.ts` (default time zone, `Pacific/Kiritimati`, `Pacific/Honolulu`, and alongside `packages/server/test/contract.test.ts`), `bun test packages/server/test/no-desk-dependency.test.ts`, and `bun test packages/cli/test/public-files.test.ts`. All passed.

What I could not check: CI and the full `ts/` test suite (left to CI).

No findings. Ready to merge.
