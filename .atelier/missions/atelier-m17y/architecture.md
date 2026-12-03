# Mission `atelier-m17y` Architecture

Codebase-verified contracts, seams, and failure modes for conditional approvals (`Verdict::Conditional`) and removing item code staleness. Living document: update as items land.

## Walking Skeleton (`atelier-ds10` → `atelier-8y7q`)

The core + CLI work splits into two cleanly reversible vertical slices:
1. **`atelier-ds10` (Walking Skeleton):** Removes item code/file staleness (`Condition::Stale`, `SinceApproval`, `stale()`, `Repo::since_approval()`, `Repo::filed()`, unused `git::added()`), keeps the narrow post-approval guard on this item's `Goal`, `Done when`, and `Scope` plus an explicit unticked-`Done when` check at `merge` (routing refusals to `atelier submit`), preserves `merge.rs::counts()` CI checks and plan-review staleness, and rewrites the staleness/race tests. Standalone and immediately delivers half the mission's value.
2. **`atelier-8y7q` (blocked by `atelier-ds10`):** Adds item-only `Verdict::Conditional` in `atelier-core` and `atelier-cli`, syncs the minimal compile/typegen seam in `crates/atelier-desk/src/api.rs:1128` (`named!(Verdict, ...)`) and `desk/src/api/Verdict.ts:3` so `atelier-desk` and `tests/types.rs` stay green on `master` before `atelier-nct8` completes Desk UI support, and proves the full conditional lifecycle end-to-end in deterministic integration tests.

Because CI's `evals` job (`scripts/ci-jobs.sh:49-52`) runs only when `evals/` changes, both `atelier-ds10` and `atelier-8y7q` run `./evals/agent-factory/test.sh` locally against the built binary as part of their proof.

## Core State Machine & Invariants

### 1. `Verdict::Conditional` (`crates/atelier-core/src/model/review.rs:36`)
- Enum variants: `Approve`, `Conditional`, `Changes` (`#[serde(rename_all = "snake_case")]` → `approve`, `conditional`, `changes`).
- Item `Status` stays unchanged (`open`, `building`, `in_review`, `changes_requested`, `approved`, `done`, `dropped`).
- Action table (`crates/atelier-core/src/actions.rs:175-215`): add item-only `Action::VerdictConditional` (`InReview` → `Approved`, role `Reviewer`).
- `approval()` (`actions.rs:449`): matches `Some(Verdict::Approve | Verdict::Conditional)` in the latest round.
- Verdict preconditions (`actions.rs:861-888`):
  - `VerdictApprove`: zero reviewer-owned open `fix now` findings across current file and earlier rounds (unchanged).
  - `VerdictConditional`: at least one reviewer-owned open `fix now` finding in the current file, AND zero earlier reviewer-owned open findings omitted from the current file (so round-2+ conditional verdicts cannot silently drop an earlier carry; a `kept` carry becomes a condition under its new finding ID).
  - `VerdictChanges`: at least one reviewer-owned open `fix now` finding in the current file (unchanged).
- Plan reviews: refuse `verdict conditional` in CLI dispatch (`crates/atelier-cli/src/review.rs:284`), reject any hand-written `verdict: conditional` plan review in `crates/atelier-core/src/records/validate.rs:13`, and ensure `crates/atelier-core/src/plan.rs:705` and `crates/atelier-core/src/disputed.rs:152` never treat it as a valid plan approval.

### 2. Conditional Discharge & Anchor at `merge`
- **Anchor:** Required condition finding IDs come from the committed conditional review file at its verdict commit (not solely the mutable head review file), preventing silent deletion of conditions before merge.
- **Response resolution (`crates/atelier-core/src/records/body.rs:270`, `crates/atelier-core/src/review.rs:39`):**
  - For each required condition, require one unambiguous `fixed in <hash>` response under `### Responses` at the judged head; reject conflicting duplicate responses for the same finding ID.
  - Resolve `<hash>` to a unique commit in the repository where the **committed conditional verdict commit** is a **strict ancestor** of `<hash>` and `<hash>` is an ancestor of or equal to the judged item head (`crates/atelier-cli/src/merge.rs:607`). Using the verdict commit (not `review.commit`, which is recorded before the reviewer commits the verdict) guarantees citing the reviewer's own verdict commit leaves the condition open.
  - `rebutted:` on a condition holds `merge`, and `next()` (`actions.rs:1158`) / `say.rs` directs the holder to `atelier submit` (reopening fresh-reviewer review). Check interaction with the round-3 cap (`crates/atelier-core/src/view.rs:291`): a rebuttal on round 3+ should route consistently with `ChangesRequested` guidance.
  - `not built:` on a condition retains existing lead-ruling hold (`actions.rs:1038-1045`).
- **Finding closure (`model/review.rs:202-216`, `view_output.rs:364`, `atelier-desk/src/read.rs:810`):**
  - Currently `is_open()` closes a fix-now finding only via a later round's `Now:` line. Add a distinct discharged state for a conditional finding answered `fixed in <commit>` on a merged/discharged item (displayed as e.g. `fixed in <commit>, not re-reviewed`, distinct from `fixed, confirmed in round N` and `open`).

### 3. Removing Item Code Staleness & Keeping Narrow Requirements Guard
- Delete item code/file staleness: `Condition::Stale`, `SinceApproval`, `stale()`, `Repo::since_approval()`, `Repo::filed()`, and `git::added()` (if unused elsewhere) (`actions.rs:377,597,1123`, `repo.rs:790-835`, `git.rs:391`).
- Keep checkout dirt detection (`Repo::uncommitted()`, including untracked newly filed item records) and keep `NotCounted::Stale` for plan reviews (`plan.rs:608,723`).
- Keep a **narrow requirements guard** at item `merge`: block `merge` (routing the holder to `atelier submit`) if `Goal`, `Done when`, or `Scope` (`REQUIREMENTS`, `actions.rs:460`) changed between the approving review's `review.commit` and the judged head, or if any `Done when` line is unticked (note: `actions.rs:1018-1024` checks unticked boxes only for `merge --trivial` today, so enforcing it on ordinary `merge` is new; document how `ATELIER_SKIP` interacts if an item was approved past an unticked box).
- **Keep `merge.rs::counts()` (`crates/atelier-cli/src/merge.rs:1060`) and under-lock recheck (`merge.rs:140`) untouched in spirit:** CI is compared against the actual merge head (not `review.commit`), so post-approval fixes still require qualifying green CI when configured. Update the race test (`crates/atelier-cli/tests/merge.rs:1713`) and replace item-staleness refusal tests (`crates/atelier-cli/tests/merge.rs:266`).

### 4. Metadata, Timestamps, Logs & Pace
- `git::approved_at()` (`crates/atelier-core/src/git.rs:447`): currently searches Git for `"verdict: approve"`; update to match both `verdict: approve` and `verdict: conditional`.
- `log.rs` (`crates/atelier-core/src/log.rs:206`): format `Verdict::Conditional` cleanly.
- `pace.rs` (`crates/atelier-core/src/pace.rs:16-34`): count/report conditional approvals distinctly so fewer rounds are not misread as unconditional round-1 approvals.
- `commands.rs::approved_needs()` (`crates/atelier-cli/src/commands.rs:955`): replace its stale-check Git read with conditional-fix & requirements-guard evidence from the branch tip so leads and holders see identical unmet conditions (`approved, N fix(es) to make`).

### 5. Non-Blocking Post-Approval Clipboard Visibility (`atelier-t7ry`)
- To avoid false positives from clean `git merge origin/master` (including clean base edits to another hunk of a file the item also touched, where `changed_on_branch()` still false-positives), compute post-approval branch changes by virtually merging the base revision incorporated by the item head into `review.commit` (reusing the virtual-merge mechanism in `crates/atelier-cli/src/git.rs:365`, lifted to `atelier-core` if shared with Desk) and diffing against the item head, filtering `.atelier/items/<id>/`.
- For landed/merged items, use the item-side merge parent and the base revision that the item-side parent actually incorporated (merge-base of the landing merge's base parent and item-side parent, NOT the later base tip directly, so base-only commits added after the item's last sync are never misreported as item changes). Report merge conflicts or unavailable history explicitly rather than failing silently.
- Surface non-blocking summary in `atelier merge` output, `atelier show`, and core view structs consumed by `atelier-desk`.

### 6. Desk & T3 Extension Seams (`atelier-nct8`)
- `crates/atelier-desk/src/api.rs:1128` (`Verdict`), `crates/atelier-desk/src/read.rs:810-825`, `crates/atelier-desk/src/history.rs:51`.
- `desk/src/api/Verdict.ts`, `desk/src/components/Reviews.tsx:40-69` (three verdict arms + reuse `ChangedSince` on approving item review), `desk/src/lib/findings.ts:53-60` (discharged finding wording), `desk/src/lib/mission.ts:83,92` (non-bad tone for conditional history events), `desk/src/pages/Disputed.tsx:84`, `desk/src/pages/Item.tsx:15,214` (show condition qualifier from `ItemRow.needs` alongside approved badge).
- `t3-extension/src/mission/model.ts:173,276` and `t3-extension/src/home/ProjectHome.tsx:274,289`: do not label an item with open conditions as "merging", show the open-condition qualifier on loose started items on Project Home, and route conditional verdict commit subjects accurately instead of falling back to "building".
- Update `docs/architecture/desk.md` (API contract tables at lines 752, 775, 782, 1022-1023) and `docs/product/desk.md`.

### 7. Item Brief, Skill & Docs (`atelier-7mw8`)
- `crates/atelier-cli/src/output.rs:1482-1495`: split or branch the item verdict footer from the shared plan verdict formatter so only item briefs offer `atelier verdict conditional` alongside the checkability criterion (*use `conditional` only when every remaining fix has one specified outcome you would accept without reading, verified by the diff alone or a named check `merge` runs; default `Critical:` and any finding requiring edits to `Goal`, `Done when`, or `Scope` to `changes`*).
- `crates/atelier-cli/src/output.rs:1818` (`verdict_recorded`): add a third arm telling the reviewer/implementer what happens next for `conditional`.
- `skills/agent-factory/roles/implementer.md`: document answering conditional findings (`fixed in <commit>` then `atelier merge` directly, not `atelier submit`; `rebutted:` → `submit`; `not built:` → lead).
- `skills/agent-factory/SKILL.md` & `docs/product/agent-factory.md`: add one clarifying sentence that reviewer-authorized conditional approval lets the implementer discharge the named fix via commit + CI without a second review. Keep `roles/reviewer.md` lean (no unverified review checklist added).
- `AGENTS.md` (lines 31, 48, 62), `README.md` (lines 157, 202-204), `docs/product.md`, and `docs/design.md`: update `## Review`, `## Merge`, `## Decisions`, and record removed item code staleness in `## Tried and removed`.

### 8. Eval Harness & Deterministic Scenarios (`atelier-ck4r`)
- Update shared graders (`evals/agent-factory/harness/facts.py:209`, `later_round.py:64`, `sized.py:40`) to parse `conditional` verdicts and recognize conditional merges as approved.
- Update `evals/agent-factory/scenarios/vacuous-test-review/grade.py:33` so `conditional` fails alongside `approve`.
- Keep `loop-changes` as the two-round control; add fixture-tested scenarios (`conditional-mechanical`, `conditional-logic` replaying `atelier-prx5`/`atelier-8e8e`, `conditional-loop`, `conditional-rebut`, `conditional-lead`), all verified by `./evals/agent-factory/test.sh`.

## Known Rabbit Holes & Host Rollout
- **Host rollout ordering:** Older `atelier` and `atelier-desk` binaries reject `verdict: conditional` during deserialization. Before installing a CLI or skill that can write `verdict: conditional` on any host, upgrade `atelier-desk`, `desk/`, `t3-extension`, and repository CI pins (e.g., `astromech/.github/workflows/atelier.yml:25`, tracked separately in `atelier-pv58`).
- **Implementer muscle memory:** Because `submit` still works from `approved`, `status` and `roles/implementer.md` must explicitly steer an implementer with open conditional fixes toward fixing + `atelier merge`, reserving `atelier submit` for `rebutted:` findings.
