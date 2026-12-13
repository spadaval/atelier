---
schema: atelier.review
schema_version: 3
round: 1
commit: b7635c6e06f860a190104a5e0e0124ec516c17d8
reviewers:
- thread:delegated-task:command%3Amcp%3Af9f9eb3f-1076-4006-af26-6fa697c531f8%3Adelegate-task%3Afb091f40-5adb-456d-8ad4-652535bfb47b
model: gemini-4-neon
verdict: conditional
created_at: 2026-12-13T07:31:24.705747040Z
---

## Summary

Checked all 26 changed files on branch `atelier-u3i8` at commit `b7635c6e06f860a190104a5e0e0124ec516c17d8` against the item's Goal, Done when, Scope, mission `atelier-ghx8` Outcome, `architecture.md`, and sibling trial items (`atelier-19s9`, `atelier-ygil`). Verified locally:
- `bun ts/trials/u3i8/run.ts`: exited 0; 6/6 external `tsc --noEmit` fixtures passed and 12/12 design/variant scenarios passed with YAML diffs and independent reads.
- `cd ts && bun run typecheck`: exited 0.
- `cd ts && bun test trials/u3i8/u3i8.test.ts`: 12 pass, 0 fail (200 assertions).
- `cd ts && bun test packages/cli/test/dogfood.test.ts`: 6 pass, 0 fail (122 assertions).
- `atelier check`: exited 0; confirmed `ts/packages/*` and live v3 records outside `atelier-u3i8` are untouched and line counts in `ts/trials/u3i8/comparison.md` match source files.
- Ran targeted adversarial probes against the compiled `atelier-trial` binary for `--preview-ref` standalone, `show --at` against an unmerged branch modifying `atelier.ts`, and `merge` after an unreviewed post-approval code commit.

Could not check final GitHub Actions results on PR #423 (`CI/ts`, `CI/controls`, and `CI/evals` were still pending at review time; `CI/changes` and all four `Release/build` jobs passed).

- **Complexity:** high — introduces a new 24-file trial subsystem with public SDK contracts, two competing engines, an anchored-base Git/YAML runtime and module loader, a standalone compiled CLI, and a shared runner contract for `atelier-19s9` and `atelier-ygil`.
- **Value:** high — directly enables the paired architecture comparison and decision (`atelier-75lp`) required by mission `atelier-ghx8`, with every Done when line aligned to the mission Outcome.
- **Risk of merging it:** low — isolated under `ts/trials/` and `ts/tsconfig.json`, leaving production CLI code (`ts/packages/*`) and live records untouched.

The change delivers the paired thin slice cleanly and its value justifies its size. Three localized defects in policy anchoring (`show --at`/`status --at`), preview flag parsing (`--preview-ref`), and async test setup (`Bun.write`) need fixes before merge; all three have unambiguous specified outcomes verifiable by the diff and CI (`cd ts && bun run typecheck` and `cd ts && bun test`).

## Finding 1: Important: show --at and status --at execute unaccepted branch code without --preview and bypass base anchoring
Recommendation: fix now

In `ts/trials/runtime/loader.ts:203,247` and `ts/trials/cli/main.ts:166-175,227-236`, passing `--at <rev>` to `show` or `status` sets `targetCommit = opts.atCommit` and skips the `opts.base.anchored` check (`if (!opts.atCommit && !opts.base.anchored)`), without checking whether `opts.atCommit` is an ancestor of the anchored base `opts.base.tip`.

Reproduced against the compiled `atelier-trial` binary: on a trusted clone where unmerged branch `origin/p1` modifies `atelier.ts` with a `writeFileSync` side-effect marker, running `atelier-trial show p1 --at origin/p1 --json` returned exit code `0`, `policy.status: "loaded"`, and created the marker file (`branchCodeExecuted: true`). Plain read commands with `--at` therefore execute proposed branch code without `--preview`, and on an unanchored repo with `ATELIER_TRUST_WORKFLOW=1`, `--at` bypasses base anchoring completely.

Specified outcome:
- In `ts/trials/runtime/loader.ts` (`loadPolicy`), enforce `opts.base.anchored` even when `opts.atCommit` is provided (remove `!opts.atCommit` at line 247), and when `opts.atCommit` is set (outside preview mode), verify `isAncestor(opts.dir, opts.atCommit, opts.base.tip)` from `./git.ts`; if it is not an ancestor of `opts.base.tip`, return `{ status: "unanchored", ... }` with `unavailableJudgments: UNAVAILABLE_JUDGMENTS_NO_CODE` and execute no project code.
- In `ts/trials/u3i8/run.ts` (`runHistoricalNoCodeCheck`), seed the obsolete-module commit as an accepted ancestor of `origin/master` (commit the obsolete `atelier.ts` on `master`, commit the current `atelier.ts` on top, and push `master`) so historical inspection tests an accepted historical revision.
- Add a regression test in `ts/trials/u3i8/u3i8.test.ts` verifying that on a trusted clone, `show <id> --at origin/<id>` against a branch modifying `atelier.ts` with a marker file exits `0`, reports `policy.projectCodeExecuted === false`, and does not create the marker file.
- Verified by the diff and `cd ts && bun run typecheck && bun test trials/u3i8/u3i8.test.ts` (run by CI `ts` job and merge check).

## Finding 2: Important: actions --preview-ref silently ignores the ref unless --preview is also passed
Recommendation: fix now

In `ts/trials/cli/main.ts:309-317`, `previewCommit` is computed as `values.preview ? (previewRef ? refCommit(dir, previewRef) : located.commit) : undefined`. Passing `--preview-ref <ref>` without `--preview` silently sets `previewCommit` to `undefined` and evaluates the accepted base policy while reporting `preview: false, authoritative: true`. By contrast, `--preview-worktree` works standalone (line 325), `act` rejects `--preview-ref` standalone (line 395), and `--help` documents `--preview-ref REF` as an explicit option.

Reproduced against the compiled `atelier-trial` binary: `atelier-trial actions p1 --preview-ref origin/p1 --actor agent:rev --json` returned `code: 0`, `policy.preview: false`, `policy.source: "accepted base master ..."`, and master's rule guidance instead of previewing `origin/p1`.

Specified outcome:
- In `ts/trials/cli/main.ts:309-317`, resolve `previewCommit` whenever `previewRef` is passed, without requiring `--preview`: `const previewCommit = previewRef ? refCommit(dir, previewRef) : values.preview ? located.commit : undefined`, and return exit code `1` whenever `previewRef && !previewCommit`.
- Add a regression test in `ts/trials/u3i8/u3i8.test.ts` invoking `actions <id> --preview-ref origin/<id>` without `--preview` and asserting `code === 0`, `policy.preview === true`, `policy.authoritative === false`, and that the proposed branch guidance is returned.
- Verified by the diff and `cd ts && bun test trials/u3i8/u3i8.test.ts` (run by CI `ts` job).

## Finding 3: Important: Unawaited async Bun.write calls race with git add in u3i8.test.ts
Recommendation: fix now

In `ts/trials/u3i8/u3i8.test.ts:555-562`, inside the synchronous `test("trust lifecycle ...", () => { ... })` callback, three `Bun.write(...)` calls (which return Promises) are not awaited before synchronous `gitText(localDir, ["add", "."])` and `gitText(localDir, ["commit", "-q", "-m", "init"])`. Under load this can commit before `atelier.ts` or `.atelier/trial.yaml` is flushed, causing flaky failures or silently exercising the no-`atelier.ts` default branch instead of the unanchored branch.

Specified outcome:
- Replace the three `Bun.write(...)` calls at `ts/trials/u3i8/u3i8.test.ts:555-560` with synchronous `mkdirSync(..., { recursive: true })` + `writeFileSync(...)` (or make the test callback `async` and `await` each `Bun.write(...)`).
- Verified by the diff and `cd ts && bun run typecheck && bun test trials/u3i8/u3i8.test.ts` (run by CI `ts` job and merge check).

## Finding 4: Useful: approved-review-fresh merge rule claims to reject later unreviewed code edits but does not check them
Recommendation: defer
Dropped by mcp:launch:074ab8f919541de3f29861f33c9afdde9e740ba2c7fd6e3defdd9ea7a74fff25: Already fixed by atelier-19s9 in e576c4db6. Both engines refuse code edits after approval during discovery and execution. The compiled trial proves a record-only edit remains eligible.

In `ts/trials/public/engineering.ts:108-120`, `approvedReviewFreshRule` (`id: "approved-review-fresh"`) states `"Merge requires an approval targeting the branch's submitted revision with no later unreviewed code edits."`, and `ts/trials/engines/fixed.ts:95-107` uses the same rule id. Neither checks whether code commits landed after `item.reviewedCommit`.

Reproduced against the compiled `atelier-trial` binary: after approving `p1`, committing an unreviewed edit to `src/cli/x.ts` on branch `p1` and running `atelier-trial act p1 merge --actor agent:rev --json` returned exit code `0` (`ok: true`, `toStage: "done"`), landing the unreviewed edit onto `master`. Deferred because `atelier-19s9` explicitly owns delivery and refusal after an edit; `atelier-19s9` should extend `ChangeContext` and both engines to check post-review code diffs against `item.reviewedCommit`.
