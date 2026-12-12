---
schema: atelier.review
schema_version: 3
round: 1
commit: 9cf7ca81a9f5a4a1181c1434166fe7a056839fd5
reviewers:
- thread:delegated-task:command%3Amcp%3A47ae76d9-1bc7-4464-8d0a-a86390d305b9%3Adelegate-task%3Abaa9c249-4320-461e-9101-eae0a5a76df7
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T08:57:45.080132374Z
---

## Summary

I reviewed the diff from master to 9cf7ca81a9f5a4a1181c1434166fe7a056839fd5 against all three Done when lines and the Report. I checked the versioned orientation, checkout lookup through the configured prefix, shared JSON/text guidance rendering, Pi's structured standing and Rust fallback, local draft checklist reads, logging and CI wiring.

`bun run typecheck` passed. `bun test` passed 241 tests and skipped one baseline-binary comparison because no baseline was configured. `node --test test.mjs` passed all 17 tests. In a disposable copy, removing the structured status path made the prefixed-branch test fail (16 pass, 1 fail). I also exercised the extension's handlers against the real TypeScript CLI in a disposable repository with prefixed implementer and reviewer branches, which exposed the finding below.

The listed cutover fallbacks are present and documented. I did not run an installed Pi/model session, rerun every reported mutation control, or verify hosted CI. The PR reader refused with "This thread's project has no recognised remote. Pass host or url", while its accepted arguments provide neither host nor url.

## Finding 1: Switching branches leaves the reviewer edit restriction on the previous item
Recommendation: fix now

`pi-extension/index.ts:189-190` decides whether to block `edit` and `write` from cached `standing.role`. Lines 213-218 refresh that cache only after bash commands containing `atelier`. This change makes role depend on the checkout's record, so a plain branch switch now changes the correct role without updating the restriction.

I reproduced this with the real CLI and the same loaded extension: thread `both` implements `t-a` and reviews `t-r`. Start on `x/t-a`, run `git switch x/t-r`, and fire the corresponding bash `tool_result`. The live orientation names checkout item `t-r` and its reviewer, but the next `edit` is allowed. After `atelier status` refreshes the cache, switch back to `x/t-a`: `edit` is incorrectly blocked. Neither switch changes the thread's assignments. This contradicts the Report's checkout-specific restriction; the documented stale settled-log limitation does not cover allowing reviewer edits or blocking implementation.

Refresh or invalidate structured standing when the checkout changes before applying the file-change restriction. Conditional acceptance: add a handler-level regression in `pi-extension/test.mjs` that keeps one extension instance, switches a dual-role thread's real checkout from its implementer branch to its reviewer branch and back without an Atelier command, compaction or reminder, and asserts that both `edit` and `write` are blocked only on the reviewer branch. Include a switch made outside the extension's bash events so the check protects the actual checkout rather than a command spelling. The existing CI `ts` job runs `node --test test.mjs`, and `atelier merge` requires that workflow to pass on the latest code. That regression passing with the existing suites is the specified acceptable outcome.
