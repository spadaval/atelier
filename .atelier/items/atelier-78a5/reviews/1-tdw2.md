---
schema: atelier.review
schema_version: 3
round: 1
commit: aec23ddd594fbf7e55e6d5f59ffcc1300316c8f3
reviewers:
- thread:delegated-task:command%3Amcp%3A30854629-5e28-4ba6-b0c0-fb41a9accf66%3Adelegate-task%3Adf3c7268-7902-41a2-accc-15e821659418
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T10:01:36.618737472Z
---

## Summary

Reviewed `master...aec23ddd594fbf7e55e6d5f59ffcc1300316c8f3`, comparing the MCP client, thread joins, planning sessions and news with the Rust implementation and `docs/architecture/desk.md`. The controlled MCP tests exercise whole identities containing `/`, `:` and `%`, unreachable T3, token refusals, forgotten sessions, route joins, successful and refused launches, and news across restarts. No Rust service file changed.

Ran `bun run typecheck` and `bun test` from `ts`: typecheck passed; 313 tests passed, one baseline comparison was skipped, and none failed. `git diff --check master...HEAD` passed. Independently exercised the two failure cases below against disposable local fixtures and MCP stand-ins.

The existing `/var/tmp/atelier-t3-test-78a5/instance/desk.log` corroborates that the instance ran the service built from `086a79f8c1f3a7535869725f77ce3aab5a7a1d7d`. I did not independently rerun `t3-instance.mjs`, `test-contract.mjs`, the extension browser suite or Rust builds, so I cannot independently confirm the reported 35 contract assertions or rendered extension behavior. I read `controls.ts` but did not run its source mutations. The PR-status tool refused to resolve the project remote, so I could not verify PR #392's current checks through it.

## Finding 1: Shutdown leaves a planning request's operating token active
Recommendation: fix now

`ts/packages/desk/src/main.ts:47-53` stops the HTTP servers, closes only `desk.threads` (the read client), and calls `process.exit(0)`. A planning request owns a separate operating client in `ts/packages/desk/src/sessions.ts:36-43`; its `finally` cannot finish after the process exits. A normal SIGTERM during a launch therefore bypasses the required operating-token revocation and leaves that token active until its five-minute expiry.

I ran `main.ts` as a child process against the controlled MCP stand-in, with a local proxy holding the `t3_thread_launch` response. Once the command log contained `issue orchestration:read sess-1` and `issue orchestration:operate sess-2`, I sent SIGTERM. The process exited 0; the only additional command was `revoke sess-1`. There was no `revoke sess-2`. The existing process test stops with only a polling token, so it does not cover this case.

Make shutdown wait for operating-token cleanup of active planning requests before exiting. Add a process regression test that signals the service while a planning launch is outstanding and verifies that every issued operating session is revoked before the process exits.

## Finding 2: Valid repository names can stop news polling
Recommendation: fix now

`ts/packages/desk/src/news.ts:40-47` creates `seen` as a normal JavaScript object, and `news.ts:97-100` treats any value found by `seen[repo]` as an earlier observation. Repository names come from directory basenames and may legally be `constructor`, `toString` or `__proto__`. Those lookups return inherited properties before this repository has ever been observed. `compare` then reads `was.proposed.includes` and throws instead of silently recording the first look. The assignment for `__proto__` also does not create an ordinary own property, so changing only the lookup would still fail to persist that repository correctly.

I called `new News(null, null, null).observe(repo, [{ id: "t-m1", title: "Plan", proposed: true, agreed: false }])` for each name. `demo` succeeded; all three names threw `undefined is not an object (evaluating 'was.proposed.includes')`. Through `Desk.fetchAll`, this rejection aborts the remaining repositories in the round, and the same repository fails on every later round. The Rust `BTreeMap` has no corresponding restriction.

Store repository observations in a dictionary without inherited keys, including when loading existing state, and preserve the Rust JSON shape. Add coverage for a first look, proposal, merge and restart with these repository names.
