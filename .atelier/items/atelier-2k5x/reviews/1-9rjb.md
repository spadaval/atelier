---
schema: atelier.review
schema_version: 3
round: 1
commit: bcf84555dcdf5afaeecfe5e6015988a0ff07dcbb
reviewers:
- thread:delegated-task:command%3Amcp%3A4db79fd6-0118-4bb2-be43-c23314c57b0e%3Adelegate-task%3A36d0c95b-0ca7-4a8d-9384-4edc9bb8712f
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T11:19:54.357134634Z
---

## Summary

I reviewed `master...bcf84555dcdf5afaeecfe5e6015988a0ff07dcbb`, compared the new readers and forecast with Rust's `worktree.rs` and `select.rs`, and checked the CLI routing, tests, README and Report against all three checklist lines. The virtual merge, conflict fallback, base policy and component selection agree with delivery's merge path in the covered cases. `check --staged` supplies the descriptor-only entry point; installing hooks and porting their record rules remain documented cutover work. The stated omissions of `touch.rs`, `show` and `log --component` are explicit.

`bun run typecheck` and `git diff --check` pass. `bun test` passes with 406 tests passed, three Rust baseline comparisons skipped and no failures. All three skipped comparisons then passed when run separately with `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier`, an existing binary reporting version 0.11.0. I also exercised the actual CLI on disposable repositories for the two failures below, without changing implementation files. The reported negative controls were not repeated. I could not inspect PR #399's CI: T3's PR reader returned "This thread's project has no recognised remote. Pass host or url" even with the repository supplied. I did not build either implementation.

## Finding 1: Preserve the index named by a relative GIT_INDEX_FILE
Recommendation: fix now

`ts/packages/delivery/src/worktree.ts:76` replaces the incoming Git directory with the checkout root, then inherits `GIT_INDEX_FILE` unchanged. Git resolves a relative index path from that new directory. A missing alternate index is a valid empty index, so this can silently pass a broken descriptor.

In a disposable repository, I staged `api/atelier-component.toml` with `name = "Bad"`. From the root, `GIT_INDEX_FILE=.git/index atelier-next check --staged` exits 1 and names the invalid slug. From `api/`, `GIT_INDEX_FILE=../.git/index atelier-next check --staged` exits 0 and prints "Every component descriptor in the index validates (0 components)." Running Git from that same subdirectory with that environment lists the staged descriptor. Both commands name the same index, but the second validation reads a different, absent file.

Keep the relative index bound to the original working directory when changing the listing directory. Acceptance condition: add this CLI regression and make both invocations exit 1 with the `api/atelier-component.toml` problem, while preserving the existing absolute alternate-index and subdirectory tests. I would accept that outcome without another review when these regressions and the existing suite pass in the merge-gating CI `ts` job's `bun test`.

## Finding 2: Compare deleted paths before converting them to display names
Recommendation: fix now

`ts/packages/delivery/src/worktree.ts:50` compares decoded or escaped path strings, and line 52 removes non-UTF-8 descriptor problems with that same comparison. The display name of a non-UTF-8 path can equal a different valid UTF-8 filename containing literal backslash characters. Unlike Rust's raw-byte subtraction before `listed_files`, this loses the distinction and skips an existing descriptor.

I committed `bad-\xff/atelier-component.toml`, where `\xff` is four literal ASCII characters, then deleted that file without staging the deletion. I created an untracked directory whose name bytes are `62 61 64 2d ff` and put `atelier-component.toml` containing `not toml` inside it. `pathNames` displays the second descriptor as the first path, so `deleted.has(p.file)` removes its problem. The actual CLI's `check` exits 0 and reports zero valid components instead of refusing the non-UTF-8 descriptor. The existing Rust 0.11.0 binary rejects the same repository with exit 1 and the non-UTF-8-path problem.

Preserve lossless filename identity while subtracting deleted entries, and render paths only for diagnostics. Acceptance condition: add this CLI regression and make `check` exit 1 with the existing non-UTF-8-path problem for the descriptor that still exists. The existing test that excludes an actually deleted descriptor must continue to pass. I would accept that outcome without another review when these regressions and the existing suite pass in the merge-gating CI `ts` job's `bun test`.
