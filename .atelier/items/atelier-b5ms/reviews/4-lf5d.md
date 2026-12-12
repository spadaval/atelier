---
schema: atelier.review
schema_version: 3
round: 4
commit: e9c53d8d7c8cece4fde119333992e42d43e675a0
reviewers:
- thread:delegated-task:command%3Amcp%3A5610f9d5-b055-43a7-906e-c91ce0e9f3d4%3Adelegate-task%3Aa9f660b0-1262-469b-81fd-47fdb98bd4ae
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T17:32:58.855229439Z
---

## Summary

Checked carried finding 3-3kff.2 against commit 4540c80f081045a55490baffb21da049c1c460d2 and the changes since round 3. Read the snapshot reader, validator, hook, tests, controls and CI wiring. No new findings in this fix.

Validation from `ts/`: `bun test packages/cli/test/hooks.test.ts` passed all 5 tests, `bun test packages/core/test/reader.test.ts` passed all 39, and `bun run typecheck` passed. From `ts/packages/cli`, `bun test/controls.ts` caught all 8 removed guards. Tests used a disk-backed TMPDIR.

Independent disposable Git fixtures compared Bun with the installed Rust hook. Both refused a staged conditional plan review and a staged mission without Outcome beside an unchanged review with `schema_version: bad`; an explicit skip passed both validity errors. Both refused a staged malformed review even with a skip. A staged item without Goal was also refused beside an unchanged malformed review. Checked that readable items and missions survive malformed reviews, that response and carried-finding references to those reviews produce no false missing-finding errors, and that `readAt` still drops the malformed group and reports its review error.

The full suite, CI results and live LLM evals were not rechecked in this scoped round.

## Finding 1: Important: snapshot errors let invalid staged plan records pass the hook
Recommendation: fix now
Was: 3-3kff.2
Response: fixed in 4540c80f081045a55490baffb21da049c1c460d2
Now: fixed

`assemble` now catches an unreadable review inside that review's read when lenient, retaining its readable parent and siblings. `readForValidation` records the unread review's name, and the hook supplies those names to `validate` while reporting only staged records' problems. The two reported probes are refused without a skip, unchanged malformed reviews are not reported as staged problems, and the strict `readAt` behavior is preserved.
