---
schema: atelier.review
schema_version: 3
round: 3
commit: dc8bcf13a2fba7e11b3412dba7f53550f6cf0101
reviewers:
- thread:delegated-task:command%3Amcp%3A2f7b166f-3ca3-479c-9a25-2c248f8ff577%3Adelegate-task%3A5b94918c-3f70-4219-adde-e2a5a1bf3a6c
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T10:23:08.853006205Z
---

## Summary

Reviewed the changes since `e983cc6b75a4c78f921c50a0c5c9436046ac67ad` through `dc8bcf13a2fba7e11b3412dba7f53550f6cf0101`: the carried shutdown finding, tracking session requests before asynchronous preflight, refusing new sessions during shutdown, the regression test, controls and updated Report. The Goal, Done when and Scope did not change. Finding 1 is fixed; I found no new problem in this round's changes.

Ran `bun run typecheck` and `bun test packages/desk/test/` from `ts`: typecheck passed, and all 46 Desk tests passed with no failures. `git diff --check e983cc6b75a4c78f921c50a0c5c9436046ac67ad dc8bcf13a2fba7e11b3412dba7f53550f6cf0101` passed. Independently checked the previous round's concurrent SIGTERM case with the real `main.ts` process and controlled MCP stand-in. A temporary Bun preload gated request B's mission validation and observed shutdown entry; repository source files were unchanged. With A launching and B awaiting validation when SIGTERM arrived, B subsequently reached its own gated launch. Releasing A did not let the process exit. Releasing B then let it exit 0, after both operating tokens and the read token were revoked.

I read the control changes but did not run their source mutations, the full TypeScript suite, extension instance, contract or browser tests, or Rust builds. Unchanged claims remain with the earlier rounds. The PR-status tool returned "This thread's project has no recognised remote. Pass host or url." even with the repository URL, so I could not verify PR #392's checks.

## Finding 1: Shutdown leaves a planning request's operating token active
Recommendation: fix now
Was: 2-6ydz.1
Response: fixed in 768728c056c941050a898d4c4d36536ea165fcca
Now: fixed

`server.ts:327-335` tracks the complete session answer before yielding, including body parsing and mission validation. `close()` sets `closing` before draining those requests and closes the read client only afterwards. Requests arriving after that flag is set receive 503. This removes the gap where a request could issue an operating token after shutdown's snapshot without being awaited.

The added regression holds B before its body arrives while A is launching, verifies the 503 refusal, and checks every issued session was revoked before `close()` returns. The independent process check also exercised B awaiting mission validation, with separate gates proving A's completion cannot let shutdown miss B. Its command log was:

```text
issue orchestration:read sess-1
issue orchestration:operate sess-2
issue orchestration:operate sess-3
revoke sess-2
revoke sess-3
revoke sess-1
```
