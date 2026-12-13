# Trial `atelier-19s9`: Engineering Handoffs, Rewrite Replay, and Grouped Delivery

Run the complete paired trial with one command from the repository root:

```bash
bun ts/trials/19s9/run.ts
```

Pass `--json` for the full machine-readable `TrialReport` plus detailed blocker snapshots and delivery metrics. Run the full automated test suite (including direct tests for deferred finding `atelier-u3i8/1-goo8.4`, Git-only squash recovery, all four rewrite-replay strategies, competing claims, and grouped delivery on both designs):

```bash
cd ts && bun test trials/19s9/19s9.test.ts
```

## Published Artifacts

- **Shared runtime & engine extensions** (addressing `atelier-u3i8/1-goo8.4` and `atelier-19s9` delivery requirements):
  - `ts/trials/public/workflow.ts` (210 lines, +11): widened `WorkItem.requiredFor` to `string | readonly string[]`, added post-review diff fields (`reviewedCommit`, `reviewedCommitIsAncestor`, `pathsSinceReview`, `codePathsSinceReview`) and pure `blobHash(path)` to `ChangeContext`, and added optional `relatedItems` to `ActionPatch`.
  - `ts/trials/public/engineering.ts` (437 lines, +33): implemented full `approved-review-fresh` checks (`latestReview.commit === item.reviewedCommit`, `reviewedCommitIsAncestor`, `codePathsSinceReview.length === 0`) and enabled re-submission from stale `approved` (`submit-needed` guard).
  - `ts/trials/engines/fixed.ts` (438 lines, +27): implemented the exact same `approved-review-fresh` checks and stale-approved re-submit inside the hardcoded fixed engine.
  - `ts/trials/engines/programmable.ts` (**159 lines, +0**): zero changes needed to the generic programmable engine for derived blockers, round-cap rulings, grouped delivery, or post-delivery asset fitness.
  - `ts/trials/runtime/git.ts` (366 lines, +63): added `postReviewDiff`, `blobHashAt`, diverged-branch detection in `resolveItemRef`, and `--squash` support in `mergeBranchToBase`.
  - `ts/trials/runtime/records.ts` (191 lines, +9): parses `requiredFor` as either string or string array.
  - `ts/trials/cli/main.ts` (602 lines, +74): populates `ChangeContext` post-review diff & `blobHash`, refuses diverged-branch `act` calls with explicit winner & recovery instructions, applies `relatedItems` patches, and supports `act <id> merge --squash`.
  - `ts/trials/runner/git-fixture.ts` (174 lines, +56): added `enableProtectedBaseHook()` (simulated bare-repo `pre-receive` hook), `deleteRemoteBranch()`, and `clone(name, { noLocal: true })` so fresh post-squash clones transfer only reachable objects.
- **Consuming `atelier.ts` examples** (5/5 pass strict external `tsc --noEmit` against public imports only):
  - `ts/trials/19s9/examples/rules/blockers.ts` (48 lines) — shared `derivedRequiredForBlockers` and `naiveSiblingBlockers`.
  - `ts/trials/19s9/examples/{programmable,fixed}-derived.ts` (7 lines each).
  - `ts/trials/19s9/examples/{programmable,fixed}-naive-siblings.ts` (7 lines each).
  - `ts/trials/19s9/examples/programmable-grouped-delivery.ts` (305 lines) — extends `@atelier/engineering` with `rule` (round-cap lead ruling), `deliver` (grouped multi-item delivery with distinct outcomes), and `reverify` (post-delivery asset fitness drift detection).
- **Trial drivers & tests**:
  - `ts/trials/19s9/bug-fix.ts` (408 lines)
  - `ts/trials/19s9/rewrite-replay.ts` (767 lines)
  - `ts/trials/19s9/delivery.ts` (920 lines)
  - `ts/trials/19s9/run.ts` (132 lines)
  - `ts/trials/19s9/19s9.test.ts` (262 lines)

## 1. Bug Record With Fix and Git-Only Squash Recovery

Exercised identically on both `programmable` and `fixed` (`cd ts && bun test trials/19s9/19s9.test.ts -t "bug record with fix"`):

1. On branch `bug-01`, `.atelier/items/bug-01.yaml` (`kind: bug`) and `test/window.test.ts` are committed against the buggy `src/window.ts` (`next.start < prev.end` off-by-one fails to coalesce touching windows `[1, 3]` and `[3, 5]`).
2. Running `bun test test/window.test.ts` **fails** (`exit=1`).
3. Fixing `next.start <= prev.end` in `src/window.ts` makes the exact same `bun test test/window.test.ts` **pass** (`exit=0`).
4. Independent reviewer `agent:rev` inspects the submitted revision in a second checkout, runs `bun test test/window.test.ts`, records an approving sidecar review under `.atelier/items/bug-01/reviews/1-<short>.yaml`, squash-merges onto `master` via `atelier-trial act bug-01 merge --squash`, pushes `master` through the simulated protected-base hook, and deletes `origin/bug-01`.
5. From a fresh `--no-local` clone (zero feature branches, zero private refs), **Git alone** (`git log -n 1 --format=%H -- .atelier/items/bug-01.yaml`, `git diff-tree`, `git show`) recovers in **one single squash commit**:
   - The bug record (`.atelier/items/bug-01.yaml`, `stage: done`, symptom, repro command)
   - The fix diff (`src/window.ts`) and regression test (`test/window.test.ts`)
   - The exact reviewed commit SHA (`reviewedCommit`) and full acceptance rationale (`.atelier/items/bug-01/reviews/1-<short>.yaml`)
6. **Honest squash limitation observed:** after deleting `origin/bug-01` and cloning with `--no-local`, `git cat-file -e <reviewedCommit>^{commit}` returns **false** — the squash commit preserves the reviewed commit SHA as recorded metadata and preserves the final diff, but the un-squashed intermediate commit object itself is no longer reachable in the fresh clone's object graph unless a forge PR ref (`refs/pull/<n>/head`) or merge commit retains it.

## 2. Rewrite Replay (`atelier-lbf7` Provenance Subset)

Replays four real milestones from `atelier-lbf7` under identical simulated protected-base constraints (`cd ts && bun test trials/19s9/19s9.test.ts -t "rewrite replay"`):

- **Event 1 (`e7cb6b359`):** `atelier-gz5j` splits into `atelier-xzg8` (required for `atelier-k2if`) and `atelier-6tem` (required for both `atelier-2463` and `atelier-k2if`).
- **Event 2 (`7189a9321`):** `atelier-svrd` hits round 3 `changes_requested` (the round cap) while active on branch `atelier-svrd`; lead files enabler `atelier-lg09` blocking `atelier-svrd`.
- **Event 3 (`98f355815`, `ca009d5db`, `aa93f1f6e`):** earlier slices land; `atelier-k2if` splits into `atelier-43ls`, `atelier-zsqd` (required for `atelier-k2if`) and unrelated post-cutover follow-up `atelier-zmho` (blocked by human gate `atelier-en75`, **not** required for `atelier-k2if`).
- **Event 4:** `atelier-43ls` and `atelier-zsqd` land; `atelier-k2if` must have **0 blockers** while `atelier-zmho` remains blocked by `atelier-en75`.

| Design | Strategy | Useful Decisions | Admin Edits | Total Record Writes | Protected-Base Merges | Real Git Conflicts | False-Positive Blockers | Human Interruptions | Round-Cap `rule` Action |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `programmable` | `explicit-unbatched` | 6 | 4 | 10 | 10 | **1** (`atelier-svrd.yaml`) | 0 | 2 | n/a |
| `programmable` | `explicit-batched` | 6 | 4 | 10 | 3 | **1** (`atelier-svrd.yaml`) | 0 | 2 | n/a |
| `programmable` | `derived-links` | **7** | **0** | **7** | **3** | **0** | **0** | **1** | **Yes (`rule` + submit guard)** |
| `programmable` | `naive-siblings` | 6 | 2 | 8 | 3 | **1** (`atelier-svrd.yaml`) | **2** (`atelier-zmho`) | 2 | n/a |
| `fixed` | `explicit-unbatched` | 6 | 4 | 10 | 10 | **1** (`atelier-svrd.yaml`) | 0 | 2 | n/a |
| `fixed` | `explicit-batched` | 6 | 4 | 10 | 3 | **1** (`atelier-svrd.yaml`) | 0 | 2 | n/a |
| `fixed` | `derived-links` | **6** | **0** | **6** | **3** | **0** | **0** | **1** | **No (`unknown action "rule"`)** |
| `fixed` | `naive-siblings` | 6 | 2 | 8 | 3 | **1** (`atelier-svrd.yaml`) | **2** (`atelier-zmho`) | 2 | n/a |

**Key findings from the replay:**

1. **Batching alone reduces merges (10 -> 3) but does NOT eliminate administrative edits or conflicts.** Both `explicit-unbatched` and `explicit-batched` still modify `atelier-2463.yaml`, `atelier-k2if.yaml`, and active `atelier-svrd.yaml` on `master`, triggering a real Git merge conflict when branch `atelier-svrd` merges `origin/master`.
2. **Derived `requiredFor` links eliminate 100% of administrative target edits (4 -> 0) and 100% of merge conflicts (1 -> 0)** on **both** engines, because both `@atelier/engineering` and `@atelier/fixed` accept the exact same `blockers(item, work)` hook from `rules/blockers.ts`. Every genuine blocker is reported by name and reason immediately after every split.
3. **Naive "every unfinished sibling blocks cutover" fails on unrelated follow-up (`design.md`).** `naive-siblings` falsely blocks `atelier-k2if` on `atelier-zmho` (which waits on post-cutover human gate `atelier-en75`), leaving `atelier-k2if` stuck even after `atelier-43ls` and `atelier-zsqd` finish, forcing an extra administrative edit to evict `atelier-zmho` from the mission (mirroring commit `aa93f1f6e`).
4. **Where `programmable` vs `fixed` diverge in the replay:** `atelier-svrd`'s round-cap ruling. In `programmable`, `programmable-grouped-delivery.ts` guards `submit` after 3 `changes_requested` rounds and adds a `rule` action for `lead:*` with zero changes to `engines/programmable.ts`. In `fixed`, `act atelier-svrd rule` is refused (`unknown action "rule"; fixed lifecycle actions are claim, submit, review, merge`), so round-cap gating cannot be expressed without modifying core or tracking rulings manually in notes.

## 3. Delivery Trial and Deferred Finding `atelier-u3i8/1-goo8.4`

Exercised on both designs (`cd ts && bun test trials/19s9/19s9.test.ts -t "delivery trial"` and `-t "1-goo8.4"`):

| Capability | Programmable (`@atelier/engineering` / `@atelier/workflow`) | Fixed (`@atelier/fixed`) |
| --- | --- | --- |
| Competing claims from disconnected clones | First non-force push (`agent:impl-a`) wins; loser push & `--force` refused; diverged `act` refuses with explicit recovery (`git checkout master && git branch -D <id>`) | Identical (shared Git runtime + CLI) |
| Stale approval after unreviewed code edit (`1-goo8.4`) | `approved-review-fresh` refuses `merge` naming `reviewedCommit` and `src/cache.ts`; `.atelier/`-only edits remain mergeable; `submit` unlocks from stale `approved` | Identical (`approved-review-fresh` implemented in `engines/fixed.ts`) |
| Stale approval after rewritten branch history | `approved-review-fresh` refuses `merge` when `reviewedCommitIsAncestor === false` | Identical |
| Requested revision (`changes_requested`) -> fix -> re-review -> squash | All 3 review rounds recovered from fresh `--no-local` clone with `--no-code` and Git alone | Identical |
| One delivery with distinct results (`item-compiler` done, `item-runtime` partial) | Single `act item-compiler deliver --squash` lands 1 commit updating both items + `.atelier/deliveries/deliv-mesh-1.yaml` | **Cannot be expressed**: `deliver` refused (`unknown action`); requires 1-item `merge --squash` + manual out-of-band backlog branch (+1 extra merge, +1 manual step) |
| Post-delivery asset fitness after later edit `D2` (`assets/hull.spec.json`) | Delivery stays `done`, `item-runtime` stays `building`, and `actions item-compiler` offers `reverify` ALLOWED with blob-drift guidance | **Cannot be expressed**: `reverify` refused (`unknown action`) and all 4 fixed actions are closed at `stage: done`; requires duplicate ticket or external tool |

## 4. Observed Costs, Required Manual Steps, and Repeatable Failure Commands

### Runtime & Authoring Code Cost Delta (`atelier-u3i8` -> `atelier-19s9`)

- **Shared infrastructure delta:** `+202` lines across `runtime/git.ts` (+63), `runtime/records.ts` (+9), `cli/main.ts` (+74), and `runner/git-fixture.ts` (+56) — paid equally by both designs, except `relatedItems` (+13 lines in `cli/main.ts`) and `blobHash` (+5 lines in `git.ts`/`cli/main.ts`) which serve programmable multi-item delivery and asset freshness.
- **Engine delta:** `engines/programmable.ts` grew by **0 lines** (stays 159 lines); `public/engineering.ts` grew by `+33` lines; `engines/fixed.ts` grew by `+27` lines (now 438 lines).
- **Project `atelier.ts` cost for advanced delivery policies:** `programmable-grouped-delivery.ts` is 305 lines of ordinary TypeScript on public imports (`@atelier/workflow`, `@atelier/engineering`) to express round-cap rulings, grouped multi-item delivery, and post-delivery asset drift detection. The fixed design cannot express those three policies in `atelier.ts` at all, shifting their cost into manual steps or external tools.

### Required Manual Steps

- **Both designs:** pushing/fetching branches between clones; loser branch cleanup (`git checkout master && git branch -D <id>`) after losing a competing claim; re-submitting after a post-approval code edit; deleting merged branches after local squash.
- **Explicit blocker strategies (`explicit-unbatched`, `explicit-batched`, `naive-siblings`):** manually resolving Git merge conflicts on `.atelier/items/atelier-svrd.yaml` when active item branches merge `origin/master`; manually removing unrelated follow-up `atelier-zmho` from the mission under `naive-siblings`.
- **Fixed lifecycle only:** manually enforcing round-cap rulings out of band; manually creating a second backlog branch + merge to record partial multi-item delivery contributions on `item-runtime`; manually tracking or re-ticketing post-delivery asset staleness outside the fixed lifecycle.

### Repeatable Commands for Every Failure / Contrast Case

- **Stale approval refusal (`atelier-u3i8/1-goo8.4`) on both engines:**
  `cd ts && bun test trials/19s9/19s9.test.ts -t "deferred finding atelier-u3i8/1-goo8.4"`
- **Naive sibling false-positive blocker (`atelier-zmho` blocking `atelier-k2if`) and explicit-blocker merge conflict on `atelier-svrd.yaml`:**
  `cd ts && bun test trials/19s9/19s9.test.ts -t "atelier-lbf7 rewrite replay"`
- **Competing claim push refusal, force-push refusal, diverged-branch `act` refusal, and fixed-engine `deliver`/`reverify` refusals:**
  `cd ts && bun test trials/19s9/19s9.test.ts -t "delivery trial"`
- **Full end-to-end paired report (all 5 external typechecks + 16 design/scenario variants):**
  `bun ts/trials/19s9/run.ts`

## 5. Simulated Branch Protection vs Actual Forge Coverage

| Safeguard | Simulated in `atelier-19s9` (`origin.git/hooks/pre-receive` + local Git) | Actual Forge Coverage (GitHub Rulesets / PR API / CI) |
| --- | --- | --- |
| Reject direct unmerged pushes to `master` | **Simulated:** local `pre-receive` requires `>= 2` parents (merge commit) or a `merge ` / `deliver ` squash commit touching `.atelier/(items|deliveries)/*.yaml` | **Real:** GitHub ruleset requires pull request before merging; direct pushes rejected server-side for all non-bypass tokens |
| Reject force-pushes to `master` and claimed item branches | **Simulated:** `pre-receive` checks `git merge-base --is-ancestor` on `master` and existing item branches | **Real:** branch protection / rulesets block non-fast-forward updates and branch deletion server-side |
| Competing claim atomicity (first writer wins) | **Real Git primitive:** bare remote non-force push atomically creates `refs/heads/<id>` for the first pusher and rejects the second (`fetch first`) | **Real:** same Git ref atomicity on forge remote (plus PR uniqueness checks) |
| Actor identity & independent review authority | **Not covered:** `--actor` is caller-supplied; any local process can pass `--actor agent:rev` (`atelier-kmb9`) | **Real:** GitHub authenticates reviewer token/account, enforces CODEOWNERS, and prevents PR author from approving their own PR server-side |
| Required CI checks before merge | **Not covered:** local trial executes `bun test` in the clone; `pre-receive` does not verify remote CI status checks | **Real:** forge blocks merge until required GitHub Actions workflows succeed on the exact head commit SHA |
| Stale approval dismissal on new push | **Client-enforced:** `atelier-trial` enforces `approved-review-fresh` before `merge`, but a raw Git user pushing directly through a forge UI would bypass local CLI rules | **Real:** GitHub "Dismiss stale pull request approvals when new commits are pushed" enforces dismissal server-side on every push |
| Squash commit & pre-squash revision reachability | **Simulated:** local `merge --squash` + `push --delete`; un-squashed `reviewedCommit` is unreachable on a fresh `--no-local` clone | **Real:** GitHub squash-and-merge retains immutable `refs/pull/<n>/head` (until GC/repo transfer), keeping the reviewed commit object inspectable alongside the squash commit |
| Atomic check-then-merge (TOCTOU window) | **Not covered:** race exists between local `actions`/`act` check and `git push origin master` | **Real:** GitHub merge API / merge queue atomically verifies head SHA (`sha` parameter) and status checks at merge time |
