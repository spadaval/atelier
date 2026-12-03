# Mission `atelier-m17y` Decisions (DACI)

**Problem & Evidence (2026-12-03):**
Across 102 reviewed items in this repository:
- 63 went 2+ rounds; 24 of those (38%) had exactly one `fix now` finding in round 1, and **22 of 24 (92%)** were fixed cleanly on the first try (only 2 — `atelier-prx5`, `atelier-8e8e` — surfaced another blocking logic defect in round 2).
- 17 items (17%) ran **18 full review rounds after already reaching `approved`**, driven by `Condition::Stale` (`git diff --name-only <approved> <head>`): 13 from `git merge origin/master`, 5 from 1-line CI/whitespace/nit fixes. **0 of 18** caught a real bug (17 immediately re-approved; the sole `changes` in `atelier-ogpg` round 4 was a trailing blank line at EOF).
- Per `docs/design.md`, round 2 takes a median ~15 minutes.

**Direction from human (Sumeet, 2026-12-03):**
1. Add **conditional approval** (`verdict conditional`) for items: approved once the listed `fix now` finding(s) are fixed, with no second review round.
2. Remove the **item approval staleness blocker** (`Condition::Stale` on item code/file diffs at `merge`), while keeping **plan review staleness** (`NotCounted::Stale` in `plan.rs`) intact.

---

## Converged Engineering Decisions (DACI Explore, 2026-12-03)

Independently converged by cross-lab Contributors (`gpt-6.2-astra` on Architecture/Invariants; `claude-fable-5-2` on Product/Workflow/Skill/UX):

1. **Keep `Status::Approved`; add item-only `Verdict::Conditional` (`verdict: conditional`).**
   - No 7th item `Status` and no 4th finding recommendation (`fix now`, `defer`, `no action` stay unchanged).
   - `VerdictConditional` transitions `InReview` → `Approved` on items only. Plan reviews refuse `verdict conditional` in CLI dispatch (`crates/atelier-cli/src/review.rs`), shared record validation (`crates/atelier-core/src/records/validate.rs`), and plan approval counting (`crates/atelier-core/src/plan.rs`).
   - `verdict conditional` requires at least one reviewer-owned open `fix now` finding in the current review file AND rejects any earlier reviewer-owned open finding omitted from the file (so round-2+ conditional verdicts cannot silently drop an earlier carry; `kept` findings become conditions under their new ID).
2. **Real post-verdict fix proof at `merge`, anchored to the committed verdict.**
   - Anchor required conditional finding IDs to the committed conditional verdict (so later edits to the review file cannot erase an obligation).
   - Require one unambiguous `<finding>: fixed in <hash>` response per condition in `### Responses` at the judged head (rejecting conflicting duplicates), resolving `<hash>` to a unique commit where the **committed conditional verdict commit** is a strict ancestor of `<hash>` and `<hash>` is an ancestor of or equal to `HEAD` (so citing the reviewer's own verdict commit leaves the condition open).
   - On `rebutted:`, `merge` holds and `next()` / `status` routes the holder to `atelier submit` (opening a fresh-reviewer round). On `not built:`, `merge` holds for the mission's lead (or starter thread) to rule, as today.
3. **Never show bare `"approved"` while conditions remain open; close conditionally discharged findings cleanly.**
   - Derive one clear display state in core (`approved, N fix(es) to make`) across implementer `status`, lead `status` (`approved_needs`), `atelier show`, `atelier log`, `verdict_recorded`, Desk, and T3 extension.
   - Update `git::approved_at()` (`crates/atelier-core/src/git.rs`) so it recognizes both `verdict: approve` and `verdict: conditional`.
   - Distinguish conditionally discharged findings (*"fixed in `<commit>`, not re-reviewed"*) from reviewer-confirmed fixes (*"fixed, confirmed in round N"*) and genuinely open findings (`is_open()`), so done items do not display red "Open" findings forever after landing.
   - Report conditional merges distinctly in review pace (`crates/atelier-core/src/pace.rs`) so fewer rounds are not conflated with unconditional round-1 approvals.
4. **Preserve CI checks at `merge`.**
   - Keep `merge.rs::counts()`, which verifies CI against the actual merge `HEAD` (not `review.commit`), so post-approval code edits and conditional fixes still require qualifying green CI where configured.
5. **Host rollout order.**
   - Because `verdict: conditional` adds a record enum variant that older binaries reject, upgrade all readers (`atelier-desk`, `desk/`, `t3-extension`, and repository CI pins such as `astromech`) before installing a `conditional`-writing `atelier` binary or publishing the updated skill on a host.

---

## Settled Product & Scope Decisions (Human, 2026-12-03)

### Fork A: Post-approval requirements guard (`Goal`, `Done when`, `Scope`)
- **Decision:** **Keep a narrow requirements guard; remove all code/file staleness.**
- **Rationale:** Removing `Condition::Stale` on code/files eliminates all 18 wasted post-approval review rounds (`master` merges and CI/whitespace edits). Keeping a narrow guard that blocks `merge` if `Goal`, `Done when`, or `Scope` changed after the approving commit — or if any `Done when` box is unticked — prevents silent weakening of the item's acceptance contract after review (none of the 18 wasted rounds came from requirement edits). Post-approval edits to `.atelier/config.toml` or another item's record are not blocked by item staleness (`merge` already reads `config.toml` from `base`, and `atelier-t7ry`'s clipboard summary surfaces any post-approval change outside `.atelier/items/<id>/`).

### Fork B: Non-blocking post-approval change visibility ("clipboard" trace)
- **Decision:** **Surface non-blocking post-approval branch changes in `atelier merge` output, `atelier show`, and the Desk's existing `ChangedSince` slot on the approving review.**
- **Rationale:** Preserves Atelier's "clipboard" accountability without blocking merges. Computing the post-approval diff against a virtual merge of the incorporated base into `review.commit` (and filtering `.atelier/items/<id>/`) keeps clean `git merge origin/master` commits silent while surfacing real post-approval edits (conditional fixes, conflict edits, CI tweaks) for post-merge review and gardening.

### Fork C: Guardrails on `verdict conditional` (tool rules vs. brief judgment)
- **Decision:** **Light tool + crisp item brief.**
- **Rationale:** Binary allows 1+ open `fix now` findings with no title-prefix parsing or count cap, avoiding brittle rules that need edge-case patches (`docs/design.md`). The item review brief carries the checkability criterion (*use `conditional` only when every remaining fix has one specified outcome you would accept without reading, verified by the diff alone or a named check `merge` runs; default `Critical:` findings to `changes`*), keeping `roles/reviewer.md` lean (`docs/product/agent-factory.md`).

### Fork D: Live LLM evals vs. deterministic verification in this mission
- **Decision:** **Deterministic tests + eval harness updates + fixture-tested new scenarios in this mission; run the paid live LLM eval matrix separately afterward.**
- **Rationale:** Keeps the mission fast, deterministic, and bounded while ensuring every harness grader and replay/loop scenario is ready and tested under `./evals/agent-factory/test.sh`. `mission.md` explicitly states that live LLM calibration and production escape-rate (`caused_by`) verification remain unproven at mission close.
