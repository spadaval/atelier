---
schema: atelier.review
schema_version: 3
round: 2
commit: 6996929ce0ebbe0c22a1e8c9a0181efc96b59012
reviewers:
- thread:delegated-task:command%3Amcp%3A9f98916a-dfc1-4a9c-b47c-4ab671f54ce3%3Adelegate-task%3Ac1b23f04-d77f-49de-be6f-d2a962e88ea9
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T11:30:46.600139829Z
---

## Summary

I checked the changes since round 1 through `6996929ce0ebbe0c22a1e8c9a0181efc96b59012`, including the raw-byte deletion filtering, caller-directory listings, two new CLI regressions and the responses to both earlier findings. I compared the deletion filtering with Rust's `in_checkout`, exercised the actual CLI and Git in disposable repositories from the root and a subdirectory, and checked a temporary descriptor-only pre-commit hook. Finding 1 is withdrawn because its Git behavior claim was wrong; Finding 2 is fixed. The changed listings introduce Finding 3. I did not reopen the earlier round's judgments on the rest of the change, its scope or its unchanged checklist and Report claims.

The focused CLI/components and delivery/worktree suites pass all 32 tests. `bun run typecheck`, `git diff --check` and the full `bun test` pass: 438 passed, three baseline comparisons skipped and none failed. All three skipped comparisons pass separately with `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier`, the existing Rust 0.11.0 binary. I did not build either implementation or repeat the original negative controls. I could not inspect PR #399's CI: T3's PR reader returned "This thread's project has no recognised remote. Pass host or url" despite the repository argument.

## Finding 1: Preserve the index named by a relative GIT_INDEX_FILE
Recommendation: fix now
Was: 1-9rjb.1
Response: rebutted: Git 2.53 resolves a relative GIT_INDEX_FILE from the checkout root, not the caller directory: run from api/, GIT_INDEX_FILE=../.git/index git ls-files lists nothing and GIT_INDEX_FILE=.git/index lists api/atelier-component.toml. check --staged therefore reads the index Git reads in both invocations, before and after 147303a45, which now lists from the caller directory so Git alone resolves the path. The CLI test "check --staged reads the index a relative GIT_INDEX_FILE names as Git itself resolves it" pins that its verdict follows what git ls-files lists with the same environment, from the root and from api/.
Now: withdrawn

The rebuttal holds. On Git 2.53.0, independent CLI subprocesses and `git ls-files` agree: `.git/index` names the real index from both the root and `api/`; `../.git/index` from `api/` names an absent index for Git too. The earlier finding incorrectly said that last Git invocation listed the descriptor. The added regression passes, including the existing absolute alternate-index and subdirectory coverage.

## Finding 2: Compare deleted paths before converting them to display names
Recommendation: fix now
Was: 1-9rjb.2
Response: fixed in 147303a4538c303845d5d2d51bba103219c7b6b4
Now: fixed

Commit `147303a4538c303845d5d2d51bba103219c7b6b4` subtracts deleted entries using their raw bytes before decoding their display names. The new CLI regression passes. I independently recreated the literal `bad-\xff` tracked directory and the untracked directory ending in byte `0xff`; `check` now exits 1 and names the non-UTF-8 descriptor from both the checkout root and `api/`. The existing test excluding an actually deleted descriptor also passes.


## Finding 3: Do not skip descriptors when Git uses literal pathspecs
Recommendation: fix now

`ts/packages/delivery/src/worktree.ts:54` adds the `:/` pathspec to every checkout and index listing. `Git.run` inherits `GIT_LITERAL_PATHSPECS`; when it is `1`, Git treats `:/` as a literal filename and the listings succeed with no entries. Both descriptor readers therefore silently pass every descriptor. The previous root-based listings had no pathspec and did not have this failure.

In a disposable repository I staged `api/atelier-component.toml` with `schema_version = 3` and `name = "Bad"`. Without that variable, actual CLI subprocesses running `check` and `check --staged` each exit 1 and name the invalid slug, from both the root and `api/`. With `GIT_LITERAL_PATHSPECS=1`, all four invocations exit 0 and report zero components. Under that same environment, `git ls-files --stage` lists the broken descriptor, while the new listing with `--full-name -- :/` returns nothing. This also occurs without explicitly exporting a variable: a temporary pre-commit hook running this descriptor-only command inherited `GIT_LITERAL_PATHSPECS=1` from `git --literal-pathspecs commit`, and the invalid descriptor was committed.

Make the internal whole-checkout listings independent of the caller's literal-pathspec mode. Acceptance condition: add CLI regressions using `GIT_LITERAL_PATHSPECS=1` from the root and a subdirectory; both `check` and `check --staged` must exit 1 and name `api/atelier-component.toml` for this invalid descriptor. Preserve the relative-index, absolute alternate-index, deleted-path collision and actually-deleted-descriptor regressions. I would accept that outcome without another review when these regressions and the existing suite pass in the merge-gating CI `ts` job's `bun test`.
