---
schema: atelier.review
schema_version: 3
round: 2
commit: e983cc6b75a4c78f921c50a0c5c9436046ac67ad
reviewers:
- thread:delegated-task:command%3Amcp%3Aecc01e66-9d5e-4323-87a8-1bf64b3a9a3d%3Adelegate-task%3A9f870b73-10f9-4eae-8c98-17ef192834f1
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T10:11:58.167423580Z
---

## Summary

Reviewed the commits since `aec23ddd594fbf7e55e6d5f59ffcc1300316c8f3` through `e983cc6b75a4c78f921c50a0c5c9436046ac67ad`, checking the two carried findings, shutdown tracking, news serialization and the added regression tests. The Goal, Done when and Scope did not change. Finding 2 is fixed. Finding 1 remains open because shutdown can miss a concurrent request that is still reading its mission when shutdown begins.

Ran `bun run typecheck` and `bun test` from `ts`: typecheck passed; 315 tests passed, one baseline comparison was skipped, and none failed. The focused MCP and news run also passed all 22 tests. `git diff --check aec23ddd594fbf7e55e6d5f59ffcc1300316c8f3 e983cc6b75a4c78f921c50a0c5c9436046ac67ad` passed. Independently reproduced the remaining shutdown case both through `Desk.close()` and with `main.ts` as a child process against the controlled MCP stand-in. The process probe used a temporary Bun preload to gate the second mission read and observe shutdown entry; repository source files were unchanged.

I read the changes to `controls.ts` but did not run its source mutations. I did not rerun the extension instance, contract or browser tests, or Rust builds; their unchanged claims remain with the earlier review. The PR-status tool reported that this thread's project has no recognised remote, including when given the repository URL, so I could not verify PR #392's current checks.

## Finding 1: Shutdown leaves a planning request's operating token active
Recommendation: fix now
Was: 1-tdw2.1
Response: fixed in 58650f3edf5a876145ede0a0e30a1aff0bc3dd94
Now: kept

The single-launch case is fixed, but the same token leak remains with concurrent accepted requests. `ts/packages/desk/src/server.ts:340` awaits the mission read before adding the launch to `launching` at line 342, while `close()` at line 358 snapshots that set only once. If request A is launching and request B is still reading its mission when shutdown starts, B can finish that read and issue an operating token while shutdown waits for A. Once A finishes, shutdown closes the read client and returns without waiting for B. `main.ts:53` then exits before B's operating-token cleanup.

I reproduced that sequence against the controlled MCP stand-in with the real `main.ts` process. After A reached its gated launch and B reached a gated mission read, I sent SIGTERM, waited until `close()` had taken its snapshot, let B reach its own gated launch, then released A. The child exited 0 with this command log:

```text
issue orchestration:read sess-1
issue orchestration:operate sess-2
issue orchestration:operate sess-3
revoke sess-2
revoke sess-1
```

There was no `revoke sess-3` before process exit. The direct `Desk.close()` probe likewise returned while B was outstanding; only releasing B afterwards produced `revoke sess-3`. The added regression test covers one launch that is already tracked, so it does not catch this interleaving.

Prevent accepted requests from issuing operating tokens after shutdown begins, or track and drain each complete session request before its first asynchronous preflight step. Add a process regression with A launching and B awaiting mission validation when SIGTERM arrives, and verify that every issued operating session is revoked before exit.

## Finding 2: Valid repository names can stop news polling
Recommendation: fix now
Was: 1-tdw2.2
Response: fixed in 58650f3edf5a876145ede0a0e30a1aff0bc3dd94
Now: fixed

`news.ts` now uses a `Map` for both empty and loaded observations. Loading enumerates JSON's own keys, and saving uses `Object.fromEntries`, preserving the Rust JSON shape and an own `__proto__` property. The added test passes for `constructor`, `toString` and `__proto__`, covering a silent first look, proposal, restart without duplicate news, merge and persisted state.
