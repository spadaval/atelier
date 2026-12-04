---
schema: atelier.item
schema_version: 3
id: atelier-8y7q
title: Add Verdict::Conditional and conditional merge verification in core and CLI
status: in_review
mission: atelier-m17y
labels: []
priority: high
blocked_by:
- atelier-ds10
implementers:
- thread:delegated-task:command%3Amcp%3Ab418fb1c-6e79-4f8d-a43e-62726a5143e1%3Adelegate-task%3Afd707712-86c8-4af4-9dd8-67d874510619
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:47:30.616592721Z
---

## Goal

Add item-only conditional approval (`atelier verdict conditional`) in `atelier-core` and `atelier-cli` on top of `atelier-ds10`, anchor conditions to the committed conditional verdict commit, verify post-verdict fix commits at `merge`, close conditionally discharged findings cleanly, keep Desk API compilation/typegen green, and prove the full conditional lifecycle with deterministic tests. See `.atelier/missions/atelier-m17y/architecture.md` and `decisions.md` for verified seams and settled decisions.

## Done when

- [x] `Verdict::Conditional` (`verdict: conditional`) is supported in `atelier-core` and `atelier-cli` for items (`atelier verdict conditional`, `InReview` → `Approved`), requires at least one reviewer-owned open `fix now` finding in the current review file, and rejects omitted earlier reviewer-owned open findings.
- [x] Plan reviews refuse `verdict conditional` in CLI dispatch, shared record validation (`records/validate.rs`), and plan approval counting (`plan.rs`).
- [x] At `merge`, required conditional finding IDs are anchored to the committed conditional verdict; each condition requires one unambiguous `<finding>: fixed in <hash>` response (rejecting conflicting duplicates) resolving to a unique commit strictly after the committed conditional verdict commit and `<= HEAD` (tested so citing the reviewer's own verdict commit leaves the condition open, while citing a subsequent fix commit allows merge once other checks pass); `rebutted:` holds `merge` and directs the holder to `atelier submit` via `next()`/`status`; `not built:` holds for the lead as before.
- [x] `git::approved_at()`, `log`, `pace`, `status` (holder and lead `approved_needs`), `show`, `verdict_recorded`, and finding closure (`is_open()` / discharged display) recognize `Verdict::Conditional`, never show bare `"approved"` while conditions remain open, and distinguish conditionally discharged findings (`fixed in <commit>, not re-reviewed`) from reviewer-confirmed fixes and open findings.
- [x] Minimal `atelier-desk` enum (`api.rs`) and `desk/src/api/Verdict.ts` sync keeps the whole workspace compiling and `cargo test --workspace`, `atelier check`, and local `./evals/agent-factory/test.sh` passing against the built binary.

## Scope

In: `crates/atelier-core/`, `crates/atelier-cli/`, minimal `Verdict::Conditional` enum/typegen sync in `crates/atelier-desk/src/api.rs` and `desk/src/api/Verdict.ts`, and Rust integration tests.
Out: removing item code staleness (`atelier-ds10`), non-blocking post-approval branch-diff computation/display (`atelier-t7ry`), full Desk and T3 extension UI rendering (`atelier-nct8`), item review brief calibration prose / Agent Factory skill / docs (`atelier-7mw8`), and eval harness updates (`atelier-ck4r`).

## Report

An item reviewer can now run `atelier verdict conditional`: the item moves `in_review` to `approved`, and the fix-now findings the review file holds open become its conditions. The implementer fixes each, answers `<finding>: fixed in <commit>`, and `atelier merge` merges with no second round once every cited commit checks out.

What `merge` checks, in `Repo::approved_requirements` (`crates/atelier-core/src/repo.rs`):
- The conditions are read from the review file as the commit that first recorded `verdict: conditional` holds it (`git log --reverse -G`, then read back to confirm the front matter says `conditional`). Editing the review file afterwards, even flipping it to `approve` and deleting the finding, takes no condition away.
- Each condition needs one answer. Identical duplicate lines count as one; different lines hold the merge as conflicting.
- A `fixed in <hash>` must be a hex name of exactly one commit in the clone, in the branch head's history, and strictly after the verdict commit. Citing the verdict commit, a non-hash like `HEAD`, or a commit off the branch each hold the merge with their own message.
- `rebutted:` holds `merge`, counts as `requires_resubmit`, and `next()` sends the holder to `atelier submit`. `not built:` on a condition is a `WaitsOnLead` hold read from the anchored condition, so lowering the finding in the review file afterwards cannot remove it.
- `entry()` without a checkout runs the same rules from the record alone, trusting a `fixed in` hash. Core `annotate` then replaces them with the git-checked ones read at the tip the record came from. `status` (the holder's item, held, others' and led items), `show`, mission views and the Desk's needs-human rows all go through `annotate`, so every view agrees with `merge`. This replaces the CLI-only `approved_needs`.

Display: `Entry::fixes` carries the open conditions, and `say::entry_status` / `say::fixes` print `approved, N fix(es) to make`, and `N condition(s) wait(s) on the lead` for a condition answered `not built`, in the holder's status, the lead's mission lines, the backlog's "held by others" lines and `show`. `approved_at` now matches `verdict: (approve|conditional)`, so "approved since" still appears. `log` prints `<review> conditional`, `verdict_name` and commit subjects say "conditionally approved", `verdict_recorded` tells the reviewer what the implementer does next, and review pace counts the items that merged on a conditional approval as their last round ("N merged on a conditional approval, with no further round"); an item still to merge, or one a later round reviewed again, is not counted.

Finding closure: `ItemDir::open_findings` leaves out a done item's conditions answered `fixed in <commit>` (`conditional::discharged`), and `show` prints them as `fix now, fixed in <commit>, not re-reviewed`. A fix a later round carried as fixed now prints `fix now, fixed, confirmed in round N`. `model::is_open` itself is unchanged, so the Desk's `open` flag (`atelier-desk/src/read.rs`) still marks discharged findings open; that rendering is `atelier-nct8`'s.

Plan reviews: `atelier verdict conditional` on a plan review is refused before any write, `validate` reports a plan review file with `verdict: conditional`, and plan counting gives it `NotCounted::Conditional`.

Desk: `named!(Verdict, ...)` gains `Conditional` and `desk/src/api/Verdict.ts` was regenerated with `ATELIER_UPDATE_TYPES=1`. No Desk or extension code matches `Verdict` exhaustively, so the wider union only falls through to their existing "no verdict" arms until `atelier-nct8`.

Choices worth a reviewer's look:
- A rebutted condition at round 3 or later still goes to `atelier submit`, not to the lead. The round cap triggers on a round that asks for changes, and a conditional verdict approves; changing the cap is the human's call.
- A `fixed in` must be a hex hash; ref names such as `HEAD` or a branch are refused, so the cited commit cannot move after the check.

Evidence, run in this worktree with `TMPDIR` under `~/.cache`:
- `cargo nextest run --workspace`: 497 passed, 1 skipped. New: `crates/atelier-cli/tests/conditional.rs` (12 scenario tests: verdict refusals, uncarried earlier finding, the full merge lifecycle including citing the verdict commit, a non-hash and a real fix commit, anchor against a later review edit, conflicting and identical duplicates, rebuttal to submit, not built to lead with its qualified label, a condition lowered to defer after the verdict still waiting on the lead, `show` and another thread's `status` checking a fix commit as `merge` does, the lead's view and pace before and after merge, log, plan-review refusal in CLI, `check` and plan merge counting), and core cases in `crates/atelier-core/tests/actions.rs`.
- `cargo clippy --all-targets -- -D warnings` and `cargo fmt -- --check`: clean.
- `atelier check` with the built binary: passes.
- `./evals/agent-factory/test.sh` against `target/debug/atelier` built from this branch: "All eval fixtures and harness tests pass." (about 12 minutes on this host), in round 1 and again at d36196f.
- Not run locally: the Desk app's `tsc` and vitest, since `desk/node_modules` is not installed here. CI's `desk` job runs them because `desk/src/api/Verdict.ts` changed.

### Responses

- 1-dkqm.1: fixed in d36196f
- 1-dkqm.2: fixed in d36196f
- 1-dkqm.3: fixed in d36196f
- 1-dkqm.4: fixed in d36196f
