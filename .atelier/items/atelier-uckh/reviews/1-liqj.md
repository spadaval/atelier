---
schema: atelier.review
schema_version: 3
round: 1
commit: 0f8825db37067fa80624fd1b31e9c9d2d7443432
reviewers:
- thread:delegated-task:command%3Amcp%3A474f25b5-5b72-45a7-83cb-ab3aa561aa59%3Adelegate-task%3A3caf8f6e-c056-4be6-8606-141e7ee2ffd3
model: gemini-4-neon
verdict: conditional
created_at: 2026-12-31T08:59:04.161Z
---

## Summary

- **Complexity:** high. This adds a new policy loader, child-process evaluator, trust boundary, and Git-only base-resolution contract across core, CLI, hooks, delivery, `atelier-server`, and external callers.
- **Value:** high. This is the walking skeleton that the rest of mission `atelier-a7yt` builds on, and it eliminates `.atelier/config.toml` reading across `ts/packages/*/src`.
- **Risk of merging it:** medium. It runs repository TypeScript on every trusted session and commit and changes base resolution on clones with non-`origin` remotes or `origin/HEAD`, though trust gating and the temporary coexistence of `.atelier/config.toml` in this repository keep failures visible and easy to revert.

The value is worth the cost and complexity, with no unnecessary compatibility shims or transition scaffolding to shrink.

### What I checked and how

- Inspected the diff (`bb9068e0cb34...0f8825db3706`) across `ts/packages/core/src/{base,trust,project,project-files,define,evaluation,changes,presence,repository,lifecycle}.ts`, `ts/packages/workflows/src/{evaluate,sdk}.ts`, `ts/packages/cli/src/{entry,main,hooks,workflow,components,eval-loader,patterns}.ts`, `ts/packages/delivery/src/{checks,components,forecast,merge,prune,publish,forge}.ts`, `ts/packages/server/src/{entry,config,server,programs}.ts`, `ts/packages/workflow/src/{policy,engine,guide}.ts`, `scripts/ci-jobs.sh`, `.github/workflows/ci.yml`, `ts/scripts/rehearse.ts`, and `docs/product.md`.
- Ran `git grep config.toml -- ts/packages` filtered to `/src/`: zero matches. Audited every caller of `loadProject`, `projectAtBase`, `readModules`, `resolveBase`, `mayRun`, `openRepository`, and `openSession` in `ts/packages/*/src`.
- Built the branch (`bun install --frozen-lockfile && bun run typecheck && bun run build` in `ts/`) and ran targeted suites serially in a separate detached worktree: `core/test/base.test.ts` (30 pass), `core/test/project.test.ts` (23 pass), `cli/test/project.test.ts` (9 pass), `server/test/programs.test.ts` (8 pass), `server/test/frontend-requests.test.ts` (20 pass), and `server/test/desk.test.ts` (31 pass).
- Attacked the built `ts/dist/atelier` and `@atelier/core` / `@atelier/delivery` in disposable `/tmp` fixtures: verified Effect 4.2.1 throws `Untrusted` directly (so `server.ts` clears `this.remotes` on revocation), verified compiled-binary refusals on dynamic package imports, file and directory symlinks, directory named `atelier.ts`, untrusted `pre-push`, untrusted `eval`, `console.log` noise under `--json`, and `merge` refusing when a branch relaxes an imported check file; reproduced two policy-as-code holes filed below.
- Repeated the cost measurement in a scratch clone of this repository at `0f8825db3` (5 alternating runs after warmup, installed `atelier` 0.13.0 vs `ts/dist/atelier`): `status` added 94 ms (527 ms to 621 ms median; Report: +94 ms) and `check --hook pre-commit` added 82 ms (399 ms to 481 ms median; Report: +89 ms), both comfortably under the 150 ms line.
- Checked PR #534 CI (`gh pr checks 534`): `CI/changes`, `CI/controls`, `CI/server-controls`, all four `CI/evals` shards, and three `Release/build` jobs passed; `CI/ts` and `Release/build (darwin-arm64)` were still running at review time.

### What I could not check

- Did not run the full `bun test`, `controls.ts`, `ts/scripts/rehearse.ts`, or `evals/agent-factory/test.sh` locally because of the shared 16 GB host memory limit; relied on PR #534 CI for those, and `CI/ts` had not yet finished when this review was recorded.

## Finding 1: Important: Non-JS imports under `.atelier/` pass `readModules` while `isCode` treats them as records, letting a backlog branch alter policy without code review

Recommendation: fix now

`architecture.md`, Contracts requires that "`atelier.ts` and whatever it imports are code for `isCode`, wherever they sit, and a change to any of them runs every check."

In `ts/packages/core/src/changes.ts`, `isCode` only treats files under `.atelier/` matching `MODULE = /^\.atelier\/(?!(?:items|missions|work)\/).*\.(?:[cm]?[jt]sx?|json)$/` as code, and `branchChanges` checks `isCode(p.path)` without checking `view.project.files`. Meanwhile, `readModules` in `ts/packages/core/src/project-files.ts` accepts any regular blob under `.atelier/` outside `items/`, `missions/`, and `work/` regardless of extension, falling back to `tsTranspiler` in `transpilerFor`. Because Bun natively imports `.toml`, `.yaml`, and `.txt` files, and simple key-value or text files pass `tsTranspiler.scan`, `atelier.ts` can import `.atelier/policy.toml`, `.atelier/policy.yaml`, or `.atelier/policy.txt` while `isCode` returns `false`.

Reproduced in a disposable fixture: with `atelier.ts` importing `./.atelier/policy.toml` (`slug = "t"\ncmd = "false"\n`) for a root merge check, a branch `backlog/sneaky` changing `cmd = "true"` merged directly into `master` via `merge(f.dir, "anyone", { branch: "backlog/sneaky" })` with no code review and no merge checks run.

Fix at the cause: keep `readModules` and `isCode` in agreement by refusing non-module extensions in `readModules` (matching `MODULE`, or only the extensions `candidateRepoPaths` resolves), and also treat any path in `view.project.files` as code in `branchChanges`.

## Finding 2: Important: `codeChanged` in `lifecycle.ts` still ignores modules under `.atelier/`, so post-review edits to imported policy files do not invalidate approval

Recommendation: fix now

This change explicitly widens `isCode` in `ts/packages/core/src/changes.ts` so scripts and JSON files under `.atelier/` outside the records count as code, because `atelier.ts` can import them. However, `codeChanged` in `ts/packages/core/src/lifecycle.ts` (line 527) still filters changed paths with `!p.startsWith(".atelier/")` instead of `isCode(p)`.

Both `openReview` (line 889) and `verdict` (line 1065) rely on `codeChanged` to detect code pushed after a review opened and to refuse `verdict approve` on unreviewed code. Reproduced in a disposable fixture: with `atelier.ts` importing `./.atelier/policy.ts`, pushing a commit that edits `.atelier/policy.ts` on the item branch after `openReview` opened still allowed `verdict(s, "t-a1", "approve")` to succeed without noticing that code changed after the reviewed commit.

Use `isCode` (and `s.view.project.files`) in `codeChanged` so `lifecycle.ts` and `changes.ts` share one definition of code.

## Finding 3: Useful: `trust` writes `atelier.base` before confirming the resolved base tip holds `atelier.ts`

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A9a608d33-fc40-494b-a503-a32a4760df64%3Adelegate-task%3A0fd8e73f-fb15-4012-bfc6-f6a5cb6e7a5c: Fixed before the merge, in 5be4e13cc: a failed atelier trust now leaves the clone's config untouched, and a test checks it.

In `ts/packages/core/src/trust.ts` (lines 43-56), when `namedBase(git)` is undefined, `trust` checks `git.file(tip, PROJECT_FILE)` on the checked-out local branch and immediately writes `atelier.base` to `.git/config` before calling `resolveBase(git)` and checking `git.file(base.tip, PROJECT_FILE)`. If `refs/remotes/origin/<branch>` is ahead of the local branch and lacks `atelier.ts`, `resolveBase` picks the tracking tip and `trust` fails with `noProject`, leaving `atelier.base` written in local Git config. Checking `resolveBase`'s chosen tip before writing `atelier.base` (or unsetting it on failure) would keep failed `trust` calls side-effect-free.
