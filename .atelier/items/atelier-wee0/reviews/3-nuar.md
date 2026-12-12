---
schema: atelier.review
schema_version: 3
round: 3
commit: cc084290383d8dbfc0e812e7c70860a731a4efe4
reviewers:
- thread:delegated-task:command%3Amcp%3A95bca377-39af-4384-8139-5c7ee4940b2d%3Adelegate-task%3A13b1d641-67d5-4d11-aec0-ec9f62b461c3
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T10:54:23.970135830Z
---

## Summary

I reviewed the changes from `7e49928e351f5528b901d29a198d936069afba3a` to `cc084290383d8dbfc0e812e7c70860a731a4efe4`: the TOML token reader, descriptor parsing, regression tests, README and changed Report claims. Finding 1 is fixed. I found no new problem in these changes. This round leaves the earlier rounds' judgments of the unchanged code, scope and requirements in place.

`bun run typecheck` and `atelier check` pass. With `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier`, both delivery test files pass all 50 tests, including the Rust parity tests, with no skips or failures. The existing baseline reports version 0.11.0; I did not rebuild it at the submitted commit.

I also compared 72 descriptor variants through `scan`, committed-tree `select` with components off, and the Rust binary's `check` in a disposable repository. Bare, literal and Unicode-escaped keys, integer and floating-point versions, multiline descriptions, arrays and inline tables all agree. Four separate in-memory mutations removed escaped-key decoding, multiline-string handling, array handling and the first-table boundary. Each made at least one of the new tests fail, without changing repository source files.

PR #397's CI at the submitted head is failing. The `ts` job's glob parity test hit Bun's 5,000 ms timeout, which then killed a Git subprocess; its other 377 tests passed, with one skipped. That test passed locally in 4.68 seconds. The `extension` job timed out waiting for `thread-b scanned` at `t3-extension/test-extension.mjs:405`. These are reported CI failures in code unchanged since the previous review; I have not turned them into duplicate findings. Approval of this review's changes does not establish passing CI. I read the logs with `gh` after T3's PR tools returned "This thread's project has no recognised remote. Pass host or url."

I did not rerun the full local suite, build the applications, or repeat the other 35 mutation controls from earlier rounds.

## Finding 1: Reject floating-point schema versions as Rust does
Recommendation: fix now
Was: 2-z3js.1
Response: fixed in 9e46afe9e9005d5c7900f98ab63776de93a2bdd3
Now: fixed

`topLevelSpelling` now walks keys and complete TOML values rather than searching lines. Escaped keys identify the actual `schema_version`, and text inside multiline strings, arrays and inline tables cannot supply its spelling. Descriptor parsing refuses both `3.0` and `3e0` while preserving valid integer versions. The new scanning and committed-tree selection regressions pass, as do the independent Rust comparisons and mutation controls described above.
