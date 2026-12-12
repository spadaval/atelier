---
schema: atelier.item
schema_version: 3
id: atelier-78a5
title: Serve T3 Code threads, planning sessions and news from the TypeScript Desk
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-9gat
implementers:
- thread:delegated-task:command%3Amcp%3Ad19d7450-0ff9-4fb4-9851-f9d60f8195f3%3Adelegate-task%3A63c30736-c64b-47c2-bd5d-f60d4284c522
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:18.422974667Z
---

## Goal

The TypeScript Desk service (atelier-9gat) reports T3 Code as unavailable. Give it the T3 Code integration the Rust service has, so the Desk and the extension show which threads hold what, and the human can start a planning session.

## Done when

- [x] `GET /api/threads`, `/api/thread?id=&full=1`, `/api/ties?thread=` and the threads on `/api/sidebar`, `/api/launch`, `/api/motion`, the mission page and the item page come from T3 Code's MCP server under the `[t3]` configuration, in the shapes the Rust service gives (`crates/atelier-desk/src/t3.rs`, `threads.rs`). A test against a controlled MCP stand-in covers an unreachable T3, a refused token and a thread identity holding `/`, `:` and `%`.
- [x] `POST /api/sessions` starts a planning thread as `docs/architecture/desk.md` describes it: the read token finds the project, an operating token is issued for that one request and revoked whether or not the launch worked, and the token is never logged or returned. Tests cover each refusal and show the token is not in any response or log.
- [x] News of a proposed or merged plan is kept in `<state>/news.json` and sent through `[notify]` as the Rust `news.rs` does. The first look tells nothing, and a restart tells nothing twice.
- [x] The extension's T3-dependent tests (`test-contract.mjs` by hand, and `t3-instance.mjs`) are run against this service once, and the Report says what they showed.

## Report

The TypeScript Desk now reads T3 Code: the Desk and the extension show which threads hold what, and the human can start a planning session from it. Commit 086a79f8c holds the change, merged with master at e0e3e7205. The Rust service is untouched.

Evidence, line by line:

1. Threads. `ts/packages/desk/src/t3.ts` is the MCP client (token issue, `initialize`, bearer calls, one retry after a 401/403 or a forgotten session, revoke). `src/threads.ts` polls `t3_thread_list` every 10 s with the read token, keeps the last list on failure, and joins threads to identities by whole-string equality. `src/server.ts` joins them on `/api/threads`, `/api/thread?id=&full=1`, `/api/inbox`, `/api/sidebar`, `/api/launch`, `/api/motion`, `/api/disputed` and the mission and item pages; `/api/ties` was already served. `test/t3.test.ts` runs against `test/t3-stand-in.ts`, a loopback MCP server plus a `t3` command that records what it issues and revokes. It covers an identity holding `/`, `:` and `%` on every route listed, T3 unreachable (the last list is kept with its age), a refused token (revoked, replaced once, then an error), a forgotten MCP session, and bad answers (500, non-JSON, wrong shape, a failing or garbled `t3` command).
2. Sessions. `src/sessions.ts` lists projects with the read token, takes the one whose workspace root is the repository's canonical path, and only then issues an `orchestration:operate` token with a 5-minute TTL. It launches with a `clientRequestId` and revokes the token in `finally`. Tests cover: started (the stand-in's log reads `issue read`, `issue operate`, `revoke` of the operate session); T3 refusing the launch (token still revoked); no matching project (no operate token issued); T3 unreachable; no `[t3]` table; no app header; a foreign Origin; GET; a missing mission; a bad ID; an unknown repository; a body with no mission; and a read token used to launch (T3 refuses with `capability_denied`). After every test in that file, every response body and every console line is checked for the token. The service is also run as a process: its own output is checked, and SIGTERM revokes its token.
3. News. `src/news.ts` ports `news.rs`: `<state>/news.json` in the Rust format (sorted IDs, newest events first, written through `.json.partial`), `[notify] command` run with a title, a line of text and the link, and a logged failure. `test/news.test.ts` ports the Rust test and runs the Desk over real repositories. The first look tells nothing, a proposal and its merge are each told once, and a restart tells nothing twice. A repository with a record that does not read is skipped that round, so the record reading again is not news (my addition; without it a broken mission record would come back as "merged").
4. Extension. I ran a T3 test instance (`t3-instance.mjs`, T3 Nightly v0.1.11-nightly.20261117.4851, its own root under /var/tmp) with `ATELIER_DESK` pointing at this service from source. Its Desk reported `built_from` 086a79f8c and `t3.reachable: true`. The instance's waiting-for-approval thread held `atelier-fi01` on `/api/threads`, `/api/ties` and the mission page, and `/api/launch` showed it live. `/api/thread?id=<ended thread>&full=1` gave `last_line: "ready"`. `POST /api/sessions` was refused, correctly, because no instance project is rooted at the fixture repository; this also showed T3's real `t3_project_list` reads under the read token. `node test-contract.mjs` exited 0 with 35 ok lines and none failing. The extension drew the fixture mission (1/3) with both threads and their roles. To get there I patched `t3-instance.mjs` locally for one run and did not commit the patch. Its default model is gone, so I used `--model opencode/big-pickle`. Its wait for "Worked for" never matches on this T3 build, so I loosened that wait. Both are filed as atelier-u914.

Checks: `bun run typecheck` and the `ts` tests pass. `bun test/controls.ts` catches all 37 guards, 15 of them new: the read scope for polling, the operate scope for a launch, revoking the operate token, no operate token without the project, the one retry, revoking a refused token, reopening a forgotten session, the token kept out of an issue error, revoking on stop, the first look, news across a restart, skipping a repository whose records do not read, waiting on stop for every session request accepted, from its arrival, and refusing new ones with 503 once stopping (1-tdw2.1, 2-6ydz.1), and keeping news by repository name with no inherited keys (1-tdw2.2).

Limitations and differences:

- News `at` ends in `Z`, as every TS time does, and a launch's `clientRequestId` uses a high-resolution clock. Both are listed in `ts/README.md`.
- MCP answers are read as JSON only, as the Rust client reads them; a server-sent-events answer would be an error.
- I used the main checkout's built Desk app (`desk/dist`) for the instance run, since this branch does not touch `desk/`. I did not run `pnpm e2e`, the extension's Chrome suite or any Rust build locally; CI runs them on the pull request.
- Edits to shared files are additive: the session branch in `acting` (the action's 501 is unchanged for atelier-c63p), new route bodies, and two lines in each of `ts/README.md` and `docs/architecture/desk.md`.

### Responses

- 1-tdw2.1: fixed in 58650f3edf5a876145ede0a0e30a1aff0bc3dd94
- 1-tdw2.2: fixed in 58650f3edf5a876145ede0a0e30a1aff0bc3dd94
- 2-6ydz.1: fixed in 768728c056c941050a898d4c4d36536ea165fcca

## Scope

The TypeScript service under `ts/packages/desk` only. The Rust service stays until atelier-k2if removes it.
