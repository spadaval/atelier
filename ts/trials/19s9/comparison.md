# Trial `atelier-19s9`: Engineering Handoffs, Rewrite Replay, and Grouped Delivery

> **Historical experiment (superseded).** Preserved as evidence for `atelier-75lp` ([decisions.md](../../../.atelier/missions/atelier-ghx8/decisions.md)). For the supported, editable `@atelier/workflows` + `atelier eval` examples, see [`ts/examples/README.md`](../../examples/README.md).

Run the complete paired trial with one command from the repository root (after `cd ts && bun install --frozen-lockfile`):

```bash
bun ts/trials/19s9/run.ts
```

Pass `--json` for the full machine-readable `TrialReport` plus detailed blocker snapshots, Git-verified merge/write totals, and delivery metrics. Run the automated test suites across both designs:

```bash
cd ts && bun test trials/19s9/19s9.test.ts trials/u3i8/u3i8.test.ts
```

## Published Artifacts

- **Shared runtime & engine extensions** (addressing `atelier-u3i8/1-goo8.4`, reviewed-content persistence across squash, and separated candidate vs accepted-base asset accessors):
  - `ts/trials/public/workflow.ts`: widened `WorkItem.requiredFor` to `string | readonly string[]`; added post-review diff fields (`reviewedCommit`, `reviewedCommitIsAncestor`, `pathsSinceReview`, `codePathsSinceReview`), reviewed-content snapshot fields (`mergeBaseCommit`, `codeBlobs`, `codePatch`), separated candidate `blobHash(path)` from accepted-base `acceptedBaseBlobHash(path)` (`acceptedBaseRef`, `acceptedBaseCommit`) on `ChangeContext`; added `baseCommit`, `codeBlobs`, and `patchFile` to `ReviewAssessment`; widened `SidecarWrite.content` to support raw `.patch` sidecars; added optional `relatedItems` to `ActionPatch`.
  - `ts/trials/public/engineering.ts`: implemented full `approved-review-fresh` checks, unlocked `submit` from stale `approved`, and persisted reviewed `baseCommit`, `codeBlobs`, and `.patch` sidecar on `review`.
  - `ts/trials/engines/fixed.ts`: implemented the exact same `approved-review-fresh` checks, stale-approved re-submit, and reviewed-content snapshot persistence on `review`.
  - `ts/trials/engines/programmable.ts` (**159 lines, +0**): zero changes needed to the generic programmable engine for derived blockers, round-cap rulings, grouped delivery, or post-delivery asset reverification.
  - `ts/trials/runtime/git.ts`: added `postReviewDiff`, `blobHashAt`, `reviewedCodeSnapshot`, diverged-branch detection and already-merged-branch handling in `resolveItemRef` / `ensureBranchForWrite`, and `--squash` support in `mergeBranchToBase`.
  - `ts/trials/runtime/records.ts`: parses `requiredFor` as string or string array and preserves `baseCommit`, `codeBlobs`, and `patchFile` on `ReviewAssessment`.
  - `ts/trials/cli/main.ts`: populates `ChangeContext` post-review diff, reviewed snapshot, candidate `blobHash`, and accepted-base `acceptedBaseBlobHash` (pinned to `--at` revision for historical reads); refuses diverged-branch `act` calls with winner & recovery instructions; applies `relatedItems` patches and raw text sidecars; supports `act <id> merge --squash`.
  - `ts/trials/runner/git-fixture.ts`: added `enableProtectedBaseHook()` (simulated local bare-repo `pre-receive` hook), `deleteRemoteBranch()`, and `clone(name, { noLocal: true })` so fresh post-squash clones transfer only reachable Git objects.
- **Consuming `atelier.ts` examples** (5/5 pass strict external `tsc --noEmit` against public imports only):
  - `ts/trials/19s9/examples/rules/blockers.ts` — shared `derivedRequiredForBlockers` and `naiveSiblingBlockers`.
  - `ts/trials/19s9/examples/{programmable,fixed}-derived.ts` and `{programmable,fixed}-naive-siblings.ts`.
  - `ts/trials/19s9/examples/programmable-grouped-delivery.ts` — extends `@atelier/engineering` with `rule` (round-cap lead ruling), `deliver` (grouped multi-item delivery with distinct outcomes), and `reverify` (post-delivery asset fitness verified against `acceptedBaseBlobHash` and published via `merge-branch`).
- **Trial drivers & tests**: `ts/trials/19s9/bug-fix.ts`, `ts/trials/19s9/rewrite-replay.ts`, `ts/trials/19s9/delivery.ts`, `ts/trials/19s9/run.ts`, and `ts/trials/19s9/19s9.test.ts`.

## 1. Bug Record With Fix and Git-Only Squash Verification

Exercised identically on both `programmable` and `fixed` (`cd ts && bun test trials/19s9/19s9.test.ts -t "bug record with fix"`):

1. On branch `bug-01`, `.atelier/items/bug-01.yaml` (`kind: bug`) and `test/window.test.ts` are committed against the buggy `src/window.ts` (`next.start < prev.end` fails to coalesce touching windows `[1, 3]` and `[3, 5]`).
2. Running `bun test test/window.test.ts` **fails** (`exit=1`) on the regression assertion.
3. Fixing `next.start <= prev.end` in `src/window.ts` makes the exact same `bun test test/window.test.ts` **pass** (`exit=0`).
4. Independent reviewer `agent:rev` inspects the submitted revision in a second checkout, runs `bun test test/window.test.ts`, and records an approving review under `.atelier/items/bug-01/reviews/1-<short>.yaml` together with `baseCommit` (merge-base on `master`), `codeBlobs` (exact Git blob OIDs for every changed non-`.atelier/` file), and `.atelier/items/bug-01/reviews/1-<short>.patch` (`git diff --full-index --binary <mergeBase>..<reviewedCommit> -- <codePaths>`).
5. The reviewer squash-merges onto `master` (`atelier-trial act bug-01 merge --squash`), pushes `master` through the simulated protected-base hook, and deletes `origin/bug-01`.
6. From a fresh `--no-local` clone (zero feature branches, zero private refs), **Git alone** recovers and **verifies actual reviewed content** in one squash commit:
   - `git log -n 1 --format=%H -- .atelier/items/bug-01.yaml` locates the single squash commit containing the bug record (`stage: done`, symptom, repro command), fix (`src/window.ts`), regression test (`test/window.test.ts`), review rationale YAML, and reviewed `.patch` sidecar.
   - `git cat-file -e <baseCommit>^{commit}` succeeds (the merge-base is in ordinary `master` history).
   - `git show <squash>:<patchFile>` matches `git diff --full-index --binary <baseCommit>..<squash> -- <codePaths>` **byte-for-byte**.
   - Every changed non-`.atelier/` file in `<squash>` has the exact Git blob OID recorded in `codeBlobs` (and no unreviewed code path changed).
   - Applying `<patchFile>` onto `<baseCommit>` in a clean detached worktree reconstructs the exact reviewed blob OIDs.
   - Negative unit tests (`post-squash reviewed-content verifier negative checks`) prove that omitting `patchFile`/`codeBlobs` or tampering with `src/window.ts` fails verification.
   - **Squash commit-object note:** as expected after a Git squash merge and remote branch deletion, the pre-squash branch commit object itself (`git cat-file -e <reviewedCommit>^{commit}`) is no longer reachable in the fresh clone; what survives and is cryptographically verified in ordinary Git history is the exact reviewed code content (base commit + unified patch + blob OIDs) alongside the recorded `reviewedCommit` SHA and acceptance rationale.

## 2. Rewrite Replay (`atelier-lbf7` Provenance Subset)

Replays four real milestones from `atelier-lbf7` under identical simulated protected-base constraints (`cd ts && bun test trials/19s9/19s9.test.ts -t "atelier-lbf7 rewrite replay"`):

- **Event 1 (`e7cb6b359`):** `atelier-gz5j` splits into `atelier-xzg8` (required for `atelier-k2if`) and `atelier-6tem` (required for both `atelier-2463` and `atelier-k2if`).
- **Event 2 (`7189a9321`):** `atelier-svrd` hits round 3 `changes_requested` (the round cap) while active on branch `atelier-svrd`; lead files enabler `atelier-lg09` blocking `atelier-svrd`.
- **Event 3 (`98f355815`, `ca009d5db`, `aa93f1f6e`):** 7 earlier slices land; `atelier-k2if` splits into `atelier-43ls`, `atelier-zsqd` (required for `atelier-k2if`) and unrelated post-cutover follow-up `atelier-zmho` (blocked by human gate `atelier-en75`, **not** required for `atelier-k2if`).
- **Event 4:** `atelier-43ls` and `atelier-zsqd` land (2 landings); `atelier-k2if` must have **0 blockers** while `atelier-zmho` remains blocked by `atelier-en75`.

All merge and record-write totals below are **measured directly from Git** (`git rev-list --first-parent --merges --count origin/master` and `git log --no-merges --name-only <initialMaster>..origin/master -- .atelier/items/` plus post-seed writes on `origin/atelier-svrd`). Common pre-replay setup (`6` submit/review writes seeding 3 rounds on `atelier-svrd`) is excluded from the replay write totals and identical across all 8 runs. `Modeled Human Interruptions (est.)` is a scripted estimate (1 for Event 2's round-cap ruling + 1 when a real Git merge conflict occurs), **not** an observed live human action.

| Design | Strategy | Coord New Items | Admin Edits | Conflict / Rule Branch Writes | Common Item Landings | Observed Replay Record Writes (Git) | Coord Merges | Common Landing Merges | Observed Protected-Base Merges (Git) | Real Git Conflicts | False-Positive Blockers | Modeled Human Interruptions (est.) | Round-Cap `rule` Action |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `programmable` | `explicit-unbatched` | 6 | 4 | 1 (conflict) | 9 | 20 | 10 | 9 | 19 | **1** (`atelier-svrd.yaml`) | 0 | 2 | n/a |
| `programmable` | `explicit-batched` | 6 | 4 | 1 (conflict) | 9 | 20 | 3 | 9 | 12 | **1** (`atelier-svrd.yaml`) | 0 | 2 | n/a |
| `programmable` | `derived-links` | 6 | **0** | 1 (`rule`) | 9 | **16** | **3** | 9 | **12** | **0** | **0** | **1** | **Yes (`rule` + submit guard)** |
| `programmable` | `naive-siblings` | 6 | 2 | 1 (conflict) | 9 | 18 | 3 | 9 | 12 | **1** (`atelier-svrd.yaml`) | **2** (`atelier-zmho`) | 2 | n/a |
| `fixed` | `explicit-unbatched` | 6 | 4 | 1 (conflict) | 9 | 20 | 10 | 9 | 19 | **1** (`atelier-svrd.yaml`) | 0 | 2 | n/a |
| `fixed` | `explicit-batched` | 6 | 4 | 1 (conflict) | 9 | 20 | 3 | 9 | 12 | **1** (`atelier-svrd.yaml`) | 0 | 2 | n/a |
| `fixed` | `derived-links` | 6 | **0** | 0 | 9 | **15** | **3** | 9 | **12** | **0** | **0** | **1** | **No (`unknown action "rule"`)** |
| `fixed` | `naive-siblings` | 6 | 2 | 1 (conflict) | 9 | 18 | 3 | 9 | 12 | **1** (`atelier-svrd.yaml`) | **2** (`atelier-zmho`) | 2 | n/a |

**Key findings from the replay (within this 4-event fixture):**

1. **Batching cuts coordination merges (`10 -> 3`, total base merges `19 -> 12`) but does not eliminate administrative target edits or conflicts.** Both `explicit-unbatched` and `explicit-batched` still modify `atelier-2463.yaml`, `atelier-k2if.yaml`, and active `atelier-svrd.yaml` on `master`, triggering a real Git merge conflict when branch `atelier-svrd` merges `origin/master`.
2. **Derived `requiredFor` links eliminate all administrative target edits (`4 -> 0`) and the merge conflict (`1 -> 0`) on both engines**, because both `@atelier/engineering` and `@atelier/fixed` accept the same `blockers(item, work)` hook from `rules/blockers.ts`.
3. **Naive "every unfinished sibling blocks cutover" fails on unrelated follow-ups (`design.md`).** `naive-siblings` falsely blocks `atelier-k2if` on `atelier-zmho` (2 false-positive snapshots), leaving `atelier-k2if` stuck after `atelier-43ls` and `atelier-zsqd` finish; the replay stops after observing that stuck state rather than executing a manual eviction workaround (which in real operation mirrors commit `aa93f1f6e`).
4. **Where `programmable` vs `fixed` diverge in the replay:** `atelier-svrd`'s round-cap ruling. In `programmable`, `programmable-grouped-delivery.ts` refuses `submit` with `round-cap-ruling` after 3 `changes_requested` rounds and adds a `lead:*` `rule` action with zero changes to `engines/programmable.ts`. In `fixed`, `submit` remains allowed without a ruling and `act atelier-svrd rule` refuses with `unknown action "rule"`.

## 3. Delivery Trial and Deferred Finding `atelier-u3i8/1-goo8.4`

Exercised on both designs (`cd ts && bun test trials/19s9/19s9.test.ts -t "delivery trial"` and `-t "1-goo8.4"`):

| Capability | Programmable (`@atelier/engineering` / `@atelier/workflow`) | Fixed (`@atelier/fixed`) |
| --- | --- | --- |
| Competing claims from disconnected clones | First non-force push (`agent:impl-a`) wins; loser push & `--force` refused with specific Git/hook reasons; diverged `act` refuses naming winner & recovery command | Identical (shared Git runtime + CLI) |
| Stale approval after unreviewed code edit (`1-goo8.4`) | `approved-review-fresh` refuses `merge` naming `reviewedCommit` and `src/cache.ts`; `.atelier/`-only edits remain mergeable; `submit` unlocks from stale `approved` | Identical (`approved-review-fresh` in `engines/fixed.ts`) |
| Stale approval after rewritten branch history | `approved-review-fresh` refuses `merge` when `reviewedCommitIsAncestor === false` | Identical |
| Requested revision (`changes_requested`) -> fix -> re-review -> squash | All 3 review rounds recovered from fresh `--no-local` clone (`--no-code`), round-2 rejected patch (`TTL_MS = -5`) preserved, round-3 reviewed content verified byte-for-byte against squash tree | Identical |
| One delivery with distinct results (`item-compiler` done, `item-runtime` partial) | **1 squash commit / 1 merge** via first-class `act item-compiler deliver --squash` (validated by `delivery-input` + `approved-review-fresh`; 0 manual record commits) | **Also 1 squash commit / 1 merge** via fair batched fallback: `deliver` refuses (`unknown action "deliver"`), so the actor manually authors `.atelier/items/item-runtime.yaml` + `.atelier/deliveries/deliv-mesh-1.yaml` on the approved branch (permitted by the `.atelier/` exception) before `act item-compiler merge --squash` (1 manual record commit, no workflow-level `deliver` validation) |
| Post-delivery asset fitness across `D2` (`42 -> 60 MW`), published reverification, and `D3` (`60 -> 80 MW`) including open decision branch | Delivery stays `done`; `reverify` reads candidate assets via `blobHash` on `deliver` and accepted base assets via `acceptedBaseBlobHash` on `reverify` (rechecked on `act`, naming both read sources). `act item-compiler reverify` publishes D2 verdict onto `master` (`merge-branch`); a second checkout sees fit -> refuses duplicate `reverify` -> detects D3; even an open decision branch holding D2's older asset copy detects D3 and publishes the D3 verdict; `--at` historical reads stay pinned; missing accepted asset reports freshness as unknown | **Cannot be expressed**: `reverify` refuses (`unknown action "reverify"`) and all 4 fixed actions refuse (`stage is done`); post-delivery asset staleness requires an external tool or duplicate ticket |

**Local fetch scope note:** In both designs, `acceptedBaseBlobHash` evaluates against the latest **fetched** accepted base (`refs/remotes/origin/master` or local `master` when ahead). A local fetch says nothing about commits pushed to the remote after that fetch.

## 4. Observed Costs, Required Manual Steps, and Repeatable Commands

These figures reflect this small trial fixture (not production adoption costs):

- **Shared infrastructure & engine footprint:** `engines/programmable.ts` stayed unchanged at **159 lines**. Both `public/engineering.ts` and `engines/fixed.ts` gained the same stale-approval (`1-goo8.4`) and reviewed-snapshot persistence logic. Shared runtime extensions (`runtime/git.ts`, `runtime/records.ts`, `cli/main.ts`) serve both designs, except `relatedItems` and `blobHash`/`acceptedBaseBlobHash` which support programmable grouped delivery and accepted-base asset freshness.
- **Project `atelier.ts` authoring cost:** `programmable-grouped-delivery.ts` expresses round-cap rulings, grouped delivery, and post-delivery accepted-base reverification in one ordinary TypeScript file using only public `@atelier/workflow` and `@atelier/engineering` imports.
- **Required manual steps:**
  - **Both designs:** fetching/pushing branches between clones; loser branch cleanup after a lost competing claim; re-submitting after a post-approval code edit; deleting merged branches after local squash.
  - **Explicit blocker strategies (`explicit-unbatched`, `explicit-batched`, `naive-siblings`):** resolving the real Git merge conflict on `.atelier/items/atelier-svrd.yaml` when merging `origin/master`.
  - **Fixed lifecycle only:** enforcing round-cap rulings out of band; authoring a manual pre-merge `.atelier/` commit for partial multi-item results before `act merge --squash`; tracking and re-verifying post-delivery asset drift outside the fixed lifecycle.
- **Repeatable commands:**
  - Stale approval refusal (`atelier-u3i8/1-goo8.4`): `cd ts && bun test trials/19s9/19s9.test.ts -t "deferred finding atelier-u3i8/1-goo8.4"`
  - Bug fix + post-squash reviewed-content verification (+ negative tamper/missing checks): `cd ts && bun test trials/19s9/19s9.test.ts -t "bug record with fix|post-squash reviewed-content"`
  - Rewrite replay with Git-verified totals: `cd ts && bun test trials/19s9/19s9.test.ts -t "atelier-lbf7 rewrite replay"`
  - Delivery trial (competing claims, revision loop, fair batched fixed fallback, D2/D3/open-branch reverification, unknown freshness): `cd ts && bun test trials/19s9/19s9.test.ts -t "delivery trial|asset freshness unknown"`
  - Full paired report (5 external typechecks + 16 design/scenario variants): `bun ts/trials/19s9/run.ts`

## 5. Simulated Branch Protection vs Untested Forge Coverage

This trial runs exclusively against disposable local Git repositories (`origin.git` + separate clones). It does **not** query live forge settings, run remote CI, or rely on any forge-specific PR ref retention.

| Safeguard | What `atelier-19s9` Actually Exercises | Not Tested / Not Verified by This Trial |
| --- | --- | --- |
| Reject direct unmerged pushes to `master` | **Simulated:** local `origin.git/hooks/pre-receive` requires a 2-parent merge commit or a `merge ` / `deliver ` / `reverify ` squash commit touching `.atelier/(items|deliveries)/*.yaml` | Live forge repository rulesets, branch-protection settings, and server-side bypass permissions are not queried or verified |
| Reject force-pushes to `master` and claimed item branches | **Simulated:** local `pre-receive` checks `git merge-base --is-ancestor` on `master` and existing branches | Live forge non-fast-forward / branch-deletion ruleset enforcement is not tested |
| Competing claim atomicity (first writer wins) | **Real Git primitive:** bare-repo non-force push atomically creates `refs/heads/<id>` for the first pusher and rejects the second (`fetch first` / `non-fast-forward`) | Forge-level PR uniqueness or API-level claim locks are not tested |
| Actor identity & independent review authority | **Not covered:** `--actor` is caller-supplied; any local process can pass `--actor agent:rev` (`atelier-kmb9`) | Authenticated forge accounts, token scoping, and server-side self-approval prevention are not tested |
| Required CI checks before merge | **Not covered:** local trial runs `bun test` inside a clone; `pre-receive` checks no remote CI status | Server-side forge merge gating on remote CI status checks is not tested |
| Stale approval dismissal on new push | **Client-enforced:** `atelier-trial` enforces `approved-review-fresh` before `merge` on both engines | Server-side forge approval dismissal (which depends on live repository configuration) is not queried or verified |
| Post-squash reviewed-revision verification | **Real Git primitive (no forge PR refs):** `review` persists `baseCommit`, `codeBlobs`, and `.patch` in ordinary Git history; a fresh `--no-local` clone verifies content byte-for-byte via Git alone after branch deletion | Whether any forge retains or garbage-collects PR refs is not assumed or verified; this trial does not depend on forge PR refs |
| Atomic check-then-merge (TOCTOU window) | **Not covered:** race exists between local `actions`/`act` validation and `git push origin master` | Server-side atomic merge APIs or merge queues are not tested |
