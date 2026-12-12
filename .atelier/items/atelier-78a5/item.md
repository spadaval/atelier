---
schema: atelier.item
schema_version: 3
id: atelier-78a5
title: Serve T3 Code threads, planning sessions and news from the TypeScript Desk
status: building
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

- [ ] `GET /api/threads`, `/api/thread?id=&full=1`, `/api/ties?thread=` and the threads on `/api/sidebar`, `/api/launch`, `/api/motion`, the mission page and the item page come from T3 Code's MCP server under the `[t3]` configuration, in the shapes the Rust service gives (`crates/atelier-desk/src/t3.rs`, `threads.rs`). A test against a controlled MCP stand-in covers an unreachable T3, a refused token and a thread identity holding `/`, `:` and `%`.
- [ ] `POST /api/sessions` starts a planning thread as `docs/architecture/desk.md` describes it: the read token finds the project, an operating token is issued for that one request and revoked whether or not the launch worked, and the token is never logged or returned. Tests cover each refusal and show the token is not in any response or log.
- [ ] News of a proposed or merged plan is kept in `<state>/news.json` and sent through `[notify]` as the Rust `news.rs` does. The first look tells nothing, and a restart tells nothing twice.
- [ ] The extension's T3-dependent tests (`test-contract.mjs` by hand, and `t3-instance.mjs`) are run against this service once, and the Report says what they showed.

## Scope

The TypeScript service under `ts/packages/desk` only. The Rust service stays until atelier-k2if removes it.
