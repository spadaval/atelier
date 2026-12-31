---
schema: atelier.review
schema_version: 3
round: 1
commit: 55a806c9d6bf21bc2f7cebf58c07da4a06305bec
reviewers:
- thread:delegated-task:command%3Amcp%3A51d8a71f-8e85-4dd3-bf61-519d84ed7d34%3Adelegate-task%3A00d212c4-c41b-42b7-8a77-afaca6316887
model: gemini-4-neon
verdict: changes
created_at: 2026-12-31T07:55:34.788Z
---

## Summary

I did not open or read any other round-1 reviewer's file before writing this review and recording my verdict.

I read the mission packet at `55a806c9d6bf` (`mission.md`, `architecture.md`, `decisions.md`) and all twelve item records filed on branch `atelier-a7yt` (`atelier-uckh`, `atelier-sff0`, `atelier-sabl`, `atelier-mob2`, `atelier-lskr`, `atelier-4xxn`, `atelier-ekqo`, `atelier-21lk`, `atelier-2vny`, `atelier-ax0y`, `atelier-2hq3`, `atelier-gb37`). I verified the snapshot with `atelier check --at 55a806c9d6bf` and checked the plan's claims and contracts against the codebase in `ts/packages/{core,delivery,workflow,cli,server}/src`, `ts/packages/server/test/frontend-requests.test.ts`, `ts/packages/cli/test/{dogfood,public-files}.test.ts`, `ts/packages/delivery/test/repository-checks.test.ts`, `ts/scripts/rehearse.ts`, `pi-extension/test.mjs`, `evals/agent-factory/`, `.github/workflows/ci.yml`, `scripts/ci-jobs.sh`, `docs/product.md`, and `ts/packages/workflow/guidance/default/procedures/readiness.md`. I could not inspect Sumeet's private notes charter or the six other repositories on the first host because they live outside this repository.

- **Complexity:** high. Replaces policy, component, and workflow loading across every package, hook, and server reader, changes the trust and base-resolution boundary, adds document linting and drift reporting, and coordinates a seven-repository cutover.
- **Value:** high. Collapses four policy files into one repo-native `atelier.ts`, removes redundant TOML parsers and scans, and adds scoped threat-model and design-document checks with drift reports.
- **Risk of merging it:** medium. A bug in base selection, trust handling, or the host cutover affects every tracked repository and CI run, though the work stays in Git and can be undone by reverting the conversion commits and reinstalling the prior release.

The overall direction is sound and well sized to the historical evidence in `decisions.md`, especially keeping document linting scoped to declared contracts and leaving drift and usability checks as reports. However, several concrete defects will break Item 1 (`atelier-uckh`) in CI, leave the Git-only base/trust contract underspecified, measure the wrong pre-commit command, create a pre-merge chicken-and-egg requirement in `atelier-mob2`, and leave gaps in item dependencies, criterion ownership, and `ATELIER_SKIP` semantics.

## Finding 1: Critical: CI's ts and evals jobs break on atelier-uckh because four in-tree callers and a rehearse.ts bootstrap deadlock are missing from the plan

Recommendation: fix now

`mission.md` (`one-reader`) requires that CI's jobs pass, `mission.md` (`Authority`) forbids any build from falling back to TOML when `atelier.ts` is absent, and `atelier-uckh` requires that CI's `ts` job passes. In `.github/workflows/ci.yml` and `scripts/ci-jobs.sh`, any change under `ts/` triggers both the `ts` job and the four-part `evals` job, and both will fail on `atelier-uckh` because the plan omits four in-tree callers that still write or read `.atelier/config.toml` without `atelier.ts` or `atelier trust`:

1. `pi-extension/test.mjs:445` (run in CI's `ts` job) writes `.atelier/config.toml` into a scratch repo with no `atelier.ts`, no `atelier.base`, and no trust, then runs `ts/dist/atelier status --json`.
2. `ts/scripts/rehearse.ts` (run in CI's `ts` job) writes `.atelier/config.toml` (line 233) and `.atelier/workflow.toml` (line 333), asserts that `brief` works while untrusted (lines 386-392), and has a bootstrap deadlock in Step 6 (lines 477-490): Step 6 reads `base_branch` from `.atelier/config.toml`, clones `REPO_ROOT`, fetches `origin/master`, and runs the newly built `atelier check` on `origin/master`. On `atelier-uckh`'s own pull request, `origin/master` does not have `atelier.ts` yet, so the new binary (which cannot read TOML) will fail Step 6 before `atelier-uckh` can merge.
3. `evals/agent-factory/` (run in CI's `evals` job against `ts/dist/atelier`) writes `.atelier/config.toml` without `atelier.ts` or trust in `harness/replay.py:247`, `harness/loaded.py:96`, `scenarios/loop/lib.sh:28`, `scenarios/loop/setup.sh:53`, `scenarios/component-standards/setup.sh:20` (which also writes `atelier-component.toml`), and `scenarios/non-atelier-repo/test_grade.py:94`.
4. `ts/scripts/mirror.ts:16` and `ts/scripts/history.ts:36` read `.atelier/config.toml` directly, and `scripts/ci-jobs.sh` is not updated to trigger `ts` on root `atelier.ts` until `atelier-sff0`, even though `atelier-uckh` introduces `atelier.ts`.

Update `atelier-uckh`'s Scope and Ready for review to cover `pi-extension/test.mjs`, `ts/scripts/rehearse.ts` (including adapting Step 6 so `atelier-uckh`'s PR checks `HEAD` rather than pre-migration `origin/master`), `evals/agent-factory/` fixtures (and `component-standards/setup.sh` again in `atelier-sff0`), `ts/scripts/{mirror,history}.ts`, and `scripts/ci-jobs.sh`.

## Finding 2: Critical: The Git-only base-selection and trust contract leaves atelier.trust, non-origin forges, unanchored clones, guide, and programs.ts unspecified

Recommendation: fix now

`mission.md` (`chosen-before-run`, `untrusted`, `server`) and `architecture.md` require that the commit whose `atelier.ts` runs is chosen from Git alone before anything is imported, and that an untrusted clone runs no repository file. Checking `ts/packages/core/src/repository.ts:323-381`, `ts/packages/workflow/src/policy.ts:115-169`, `ts/packages/cli/src/main.ts:389-397`, and `ts/packages/server/src/programs.ts:57` reveals four contract holes:

1. **`atelier.trust` currently checks `config.slug`.** In `policy.ts:124`, `trusted()` compares `git config --local atelier.trust` against `base.config.slug`, and `setTrust()` writes `base.config.slug`. Once `slug` lives inside `atelier.ts`, the tool cannot read `slug` before deciding whether to import `atelier.ts`. The contract does not specify what `atelier.trust` stores and checks prior to import, how `atelier trust` anchors and trusts a clone without running untrusted code first, or how existing clones with `atelier.trust = <slug>` are handled.
2. **Choosing the tip commit from Git alone is underspecified for non-`origin` forges, local-only repos with remotes, and unanchored clones.** Today `resolveBase` (`repository.ts:351-377`) determines which remote is the forge by parsing `.atelier/config.toml` from every remote copy. Without reading `atelier.ts`, the contract does not say how Git alone handles: (a) a non-`origin` forge remote alongside `origin` (for example `ts/packages/server/test/frontend-requests.test.ts:127-164`, which declares `remote = "forge"` beside an unfetched `origin`), (b) a repository with `origin` and `refs/remotes/origin/HEAD` that declares no forge in `atelier.ts` (which would falsely fail a forge-agreement check if Git assumes `origin` is a forge), or (c) an unanchored local repository with no remotes and no `atelier.base`, where `HEAD` cannot be imported to learn `baseBranch`.
3. **`atelier guide` in an untrusted clone of a project.** `mission.md` (`untrusted`) says `guide` still works in an untrusted clone. Today `main.ts:389-397` calls `openSession` whenever `findProject` detects a project, and `atelier-sabl` moves `guide`'s `workflow` and `replace` settings into `atelier.ts`. The plan does not say whether `guide` in an untrusted project clone prints bundled default guidance with an untrusted notice or refuses.
4. **`programs.ts` calls `resolveBase(git)` while forbidding `atelier.ts` imports.** `ts/packages/server/src/programs.ts:57` calls `resolveBase(git)` when `source.branch` is omitted, yet carries the explicit invariant never to import `atelier.ts` (repeated in `atelier-sabl`). Also note that `atelier-uckh` Ready for review #8 asks for `frontend-requests.test.ts` (the request test of `atelier-w6hj`) to pass "unchanged", but line 164 constructs its fixture from a TOML string with no anchor and no trust; its fixture setup must move to `atelier.ts` while its HTTP response assertions stay unchanged.

Define these four contracts explicitly in `architecture.md` and `atelier-uckh`: split pure-Git base-ref resolution from project loading (so `programs.ts`, `presence.ts`, and `atelier trust --revoke` never run `atelier.ts`), specify the exact `atelier.trust` check and Git-only remote/tip selection rule (such as an optional `atelier.forge` local config key when the forge remote is not `origin`), specify `guide`'s behavior in an untrusted project clone, and clarify in `atelier-uckh` #8 that `frontend-requests.test.ts`'s assertions stay unchanged while its fixture migrates to `atelier.ts`.

## Finding 3: Critical: atelier-uckh tests and benchmarks check --staged instead of check --hook pre-commit, missing the hook and the cost measurement

Recommendation: fix now

`mission.md` (`cost`, `untrusted`) requires measuring the pre-commit hook's median runtime before and after `atelier-uckh` and testing that the hook refuses in an untrusted clone. However, `atelier-uckh` Ready for review #4 says "Tests cover `status`, `check --staged` as the hook runs it, and `merge`", and Ready for review #10 says "The Report gives `atelier status` and `atelier check --staged` in this repository, ten runs each, before and after".

In the codebase, the installed Git pre-commit hook runs `atelier check --hook pre-commit` (`ts/packages/delivery/src/setup.ts:25`), not `atelier check --staged`. In `ts/packages/cli/src/main.ts:317-323`, `check --staged` only calls `checkDescriptors(git, { kind: "index" })`. During `atelier-uckh` (before `atelier-sff0` moves components into `atelier.ts`), `check --staged` does not read `atelier.ts`, resolve the base, or check trust at all, whereas `check --hook pre-commit` (`ts/packages/cli/src/hooks.ts:154-225`) validates staged config and resolves the base on every commit. Running `check --staged` would therefore produce a misleading near-zero timing delta and fail to test the actual pre-commit hook in an untrusted clone.

Replace `atelier check --staged` with `atelier check --hook pre-commit` in `atelier-uckh` Ready for review #4 and #10 (and confirm how `pre-commit` validates staged `atelier.ts` edits vs ordinary commits).

## Finding 4: Important: atelier-mob2's Ready for review requires post-merge cutover proof inside its pre-merge Report, and server isRepository reads HEAD instead of the base

Recommendation: fix now

Two concrete issues affect `atelier-mob2`:

1. **Temporal chicken-and-egg in `atelier-mob2`'s Report.** Under `decisions.md` #4, `atelier-mob2` is submitted, reviewed, and merged in this repository by the released binary, which freezes its Report before merge. Yet `atelier-mob2` Ready for review #4, #5, and #6 require its Report to already contain: (a) the merged conversion commit of all seven repositories (including this repository's own conversion commit, which is `atelier-mob2`'s merge commit), (b) the host's installed `atelier` and `atelier-server` built from `atelier-mob2`'s commit or later (installing the new binary before merging the seven repositories removes the released binary needed to merge them), and (c) a subsequent item merged in this repository with its merge checks chosen from `atelier.ts`.
2. **`isRepository` checks `HEAD` instead of the base.** In `ts/packages/server/src/config.ts:244`, `isRepository(dir)` checks `git cat-file -e HEAD:.atelier/config.toml`. If `atelier-uckh` changes that to `HEAD:atelier.ts`, then `atelier-mob2` Ready for review #1 ("a listing by the server while the checkout's HEAD still names an older branch") will fail for any repository discovered under `roots` whose checkout is on a pre-conversion branch.

Keep `atelier-mob2`'s pre-merge Ready for review to what exists before merge (the converter, scratch rehearsal, bundles, deleting this repository's TOML files and comparison tests, and docs), and record the post-cutover host verification (all seven merged commits, installed binaries, active service, `atelier eval` in the vault, and the next item's merge via `atelier-lskr`) on the mission Result or a dedicated post-cutover verification step. Also note in `atelier-uckh` that `server/src/config.ts`'s `isRepository` must check the base branch (or any branch trace) rather than only `HEAD`.

## Finding 5: Important: atelier-ekqo is missing its dependency on atelier-lskr, and mission criterion no-records-needed has no owning item

Recommendation: fix now

Two breaks in the mission's item graph and coverage:

1. `atelier-ekqo` has `blocked_by: [atelier-mob2]`, so a lead could start it in parallel with `atelier-lskr`. However, `atelier-ekqo` Ready for review #2 requires adding the `userFacing` queue to `atelier docs`, which does not exist until `atelier-lskr` implements `atelier docs`.
2. `mission.md` (`no-records-needed`) requires a test that runs `atelier check`, `atelier affected`, and `atelier docs` in a repository whose only Atelier file is `atelier.ts` and verifies that each succeeds. None of the eight items includes this test in its `Ready for review`.

Change `atelier-ekqo`'s `blocked_by` to include `atelier-lskr` (replacing `atelier-mob2`), and assign the `no-records-needed` test explicitly to `atelier-4xxn` (the first item after all three commands exist) or `atelier-21lk`.

## Finding 6: Important: atelier-21lk contradicts decisions.md #9 by requiring a reviewer to see the threat model in a repository with no Atelier items

Recommendation: fix now

`decisions.md` #9 selects the private repository that serves the owner's notes vault as the second repository specifically because it has no Atelier records ("`atelier.ts` for components, documents and links, and no items or missions unless its lead wants them"). Yet `atelier-21lk` Ready for review #3 requires that repository's lead to report "that a reviewer of a later change there was shown the threat model."

In the codebase (`ts/packages/cli/src/workflow.ts:171-183` and `ts/packages/cli/src/components.ts:242`), component standards and threat-model links are only printed by `atelier brief <ID>` and `atelier review <ID>`, both of which require an Atelier item or mission. No command in the plan prints component standards for a branch or diff in a repository without Atelier records.

Resolve the contradiction in one of three ways: (a) remove the "reviewer of a later change there was shown the threat model" requirement from `atelier-21lk` #3 (leaving `atelier check` and `atelier docs` to prove the no-records case, and verifying the review brief in this repository), (b) pick an application repository already tracked with Atelier items as the second repository (which `decisions.md` #9 notes would exercise the review brief on real items), or (c) add component standards output to a no-records command such as `atelier affected`.

## Finding 7: Important: atelier-4xxn misstates ATELIER_SKIP and conflates atelier check, pre-commit, and merge

Recommendation: fix now

`atelier-4xxn` Goal states that "`atelier check`, and so the pre-commit hook and `merge`, fails" on missing declared documents, missing required headings, broken relative links, or malformed/undeclared `atelier://` links. Ready for review #5 adds: "`ATELIER_SKIP` passes the rule with a reason, as it does for every other rule of `check`."

This does not match how the three paths work today:

- `atelier check` (`ts/packages/cli/src/main.ts:317-323, 444`) never reads `ATELIER_SKIP`.
- `pre-commit` (`ts/packages/cli/src/hooks.ts:207-223`) treats descriptor problems (`d.problems`) as non-skippable (`!d.problems.length` is required for `ATELIER_SKIP` to pass), unlike record-validation, status-transition, and on-base rules.
- `merge` (`ts/packages/delivery/src/merge.ts:610-621`) does not invoke `atelier check`; it calls `select()`, whose `Invalid` problems become `refusal("invalid input", ...)`, which `ts/packages/core/src/override.ts` (`isRule`) does not allow `ATELIER_SKIP` to pass.

State clearly in `atelier-4xxn` which surfaces run the document checks (`atelier check`, `pre-commit`, and `merge`), and specify that `ATELIER_SKIP` passes document-check failures in `pre-commit` and `merge` (via a dedicated skippable rule reason in `override.ts`, rather than `invalid input`), while `atelier check` itself continues to report every failure without skipping.

## Finding 8: Shrink: Drop forge resolution from atelier docs --links (atelier-lskr) and validate atelier:// links locally via --sources

Recommendation: fix now

`mission.md` (`Outcome`), `decisions.md` #8, `architecture.md` (`links: { api: "owner/shop-api" }`), and `atelier-lskr` Ready for review #2 add a remote forge fallback to `atelier docs --links` when a reader has no local `--sources` binding.

This adds a disproportionate amount of new mechanism for a single user whose linked repositories are cloned locally on the same host:

- `atelier open` (`ts/packages/core/src/project-links.ts` and `project-source.ts`) explicitly forbids network fetches ("No fetch, project execution, working-tree fallback or writes") and already implements bounded, heading-aware local resolution from a reader-owned `--sources` file.
- Adding a forge fallback requires a new remote file-reading path in the forge layer (plus tests/mocks), a second way to parse missions and headings against remote content, a two-shape `links` schema (`architecture.md`'s sketch only shows `links: { api: "owner/shop-api" }` and does not show how to declare a private key without a forge slug), and a privacy hazard that forces `decisions.md` #8 to add a rule against naming private repositories in a public `atelier.ts`.

Shrink `links` in `atelier.ts` to a plain list of declared keys (for example `links: ["api", "vault"]`) and have `atelier docs --links --sources <file>` resolve targets locally through `resolveProjectLink`, reporting any unbound key as not checked.

## Finding 9: Useful: mission.md's deleted criterion conflicts with readiness.md's links() loop covering AGENTS.md rather than component documents

Recommendation: defer

`mission.md` (`deleted`) requires that everything listed in `decisions.md`, "What is deleted", is gone from the tree, and `decisions.md` lists "The `links()` shell loop of the readiness procedure, once `atelier check` covers what it checked." However, `ts/packages/workflow/guidance/default/procedures/readiness.md:91-99` checks `AGENTS.md` and every Markdown file `AGENTS.md` names or links, which `atelier check` explicitly does not inspect unless a component declares those files. `atelier-4xxn` Ready for review #4 already hedges this ("if `atelier check` now covers what it checked; if it does not, the Report says what it still catches").

Make the bullet in `decisions.md`, "What is deleted", conditional in the same way as `atelier-4xxn` #4 (or drop it from the unconditional `deleted` list) so `mission.md`'s **deleted** criterion does not falsely block closing the mission.
