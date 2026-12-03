---
schema: atelier.mission
schema_version: 3
id: atelier-m17y
title: Conditional approvals and removing item approval staleness
status: open
labels: []
lead: mcp:c172b764-9431-4443-9001-f8aa717f2eaa
planners:
- 04ce54ea-ef30-4742-8b16-2700c0e2297b
created_at: 2026-12-03T22:19:41.046136937Z
---

## Why

Sumeet asked for this on 2026-12-03, in a side chat of thread `mcp:48236bd3-c844-432a-9410-3a414098d49c`, after observing how often reviews with minor feedback trigger a needless second round and questioning whether Atelier's post-approval staleness rule is too strict.

Auditing all 102 reviewed items in `.atelier/items/` showed two large sources of wasted review rounds:
- **Single-finding round 2s:** 24 of 63 multi-round items (38%) had exactly one `fix now` finding in round 1, and **22 of 24 (92%)** were fixed cleanly on the first try. Only 2 (`atelier-prx5`, `atelier-8e8e`) surfaced another blocking behavioral defect in round 2.
- **Post-approval staleness re-reviews:** 17 items (17%) ran **18 full review rounds after already reaching `approved`** because `Condition::Stale` tripped on `git merge origin/master` (13 rounds) or 1-line CI/whitespace/nit edits (5 rounds). **0 of 18** caught a real bug (17 immediately re-approved; the sole `changes` in `atelier-ogpg` round 4 was a trailing blank line at EOF).

Per `docs/design.md`, a round-2 review takes a median ~15 minutes. Eliminating both categories removes roughly a third of redundant review rounds without weakening independent first-round review or CI enforcement.

## Outcome

- Item reviewers can grant **conditional approval** (`atelier verdict conditional`) when every remaining `fix now` finding has a clear, self-verifying fix that does not need a second review round. The implementer fixes each condition, cites a real commit after the conditional verdict in `### Responses`, passes CI and merge checks on `HEAD`, and merges directly without a second review.
- **Item code/file staleness no longer blocks `merge`**: catching up with `base` (`git merge origin/master`), formatting/CI fixes, and conditional fixes merge without re-review once CI passes. Editing an item's acceptance contract (`Goal`, `Done when`, `Scope`) after approval — or leaving a `Done when` box unticked — blocks `merge`, and plan-review staleness (`NotCounted::Stale`) stays unchanged.
- Every surface that shows item approval (`status`, `show`, `log`, `merge`, `atelier-desk`, and `t3-extension`) accurately distinguishes open conditional fixes from ready-to-merge approvals and closes conditionally discharged findings distinctly from reviewer-confirmed fixes.
- The three agreed clipboard surfaces (`atelier merge` output, `atelier show`, and the Desk's review `ChangedSince` slot) surface non-blocking post-approval branch changes (without noise from clean base merges) for post-merge review and gardening.
- The eval harness supports `conditional` verdicts and carries fixture-tested calibration and lifecycle scenarios ready for a follow-up live LLM evaluation run (`atelier-f2ii`).

## Success criteria

- **staleness-removed:** Deterministic tests prove an approved item with a `git merge origin/master` or post-approval code/whitespace fix merges without a second review (while CI still checks `HEAD`), whereas post-approval edits to `Goal`, `Done when`, or `Scope` (or an unticked `Done when` line) block `merge` and route back to `atelier submit`, and plan-review staleness remains enforced.
- **conditional-lifecycle:** Deterministic Rust integration tests (`cargo test --workspace`) prove an item reviewer can issue `atelier verdict conditional` on 1+ open `fix now` findings (and is refused on plan reviews, in both CLI and shared record validation, and when omitting earlier open carries); `merge` refuses until each condition has one unambiguous `fixed in <hash>` pointing to a real commit strictly after the committed conditional verdict commit and `<= HEAD` (citing the verdict commit itself leaves the condition open) and qualifying CI passes on `HEAD`; `rebutted:` routes back to `atelier submit`; `not built:` holds for the lead; and discharged findings do not display as open after merge.
- **clipboard-visibility:** Deterministic tests prove `atelier merge` output, `atelier show`, and the core view for the Desk report non-blocking post-approval branch changes cleanly, producing zero noise for clean base merges (including clean base edits to another hunk of a file the item touched, and landed items where the base advanced independently after the item's last sync).
- **desk-and-extension:** `atelier-desk`, `desk/` tests, and `t3-extension` tests pass, rendering `conditional` verdicts, open-condition qualifiers (including loose started items on `ProjectHome`), conditionally discharged findings, conditional history events, and post-approval `ChangedSince` diffs without falling back to "no verdict yet", error tones, or premature "merging" states, and `docs/architecture/desk.md` and `docs/product/desk.md` match the implementation.
- **docs-and-evals:** `atelier check`, `git diff --check`, and `./evals/agent-factory/test.sh` pass with updated graders (`facts.py`, `later_round.py`, `sized.py`, `vacuous-test-review`) and new deterministic conditional scenarios (`conditional-mechanical`, `conditional-logic`, `conditional-loop`, `conditional-rebut`, `conditional-lead`), and `AGENTS.md`, `README.md`, `docs/product.md`, `docs/design.md`, `docs/product/agent-factory.md`, and `skills/agent-factory/` match the binary.
- **rollout-plan:** The mission `Result` names the version bump/changelog status, the exact reader-first upgrade order for this host, `atelier-desk`, `t3-extension`, and repositories with pinned CI binaries, and where the deferred live eval item (`atelier-f2ii`) sits in the rollout order (before installing the binary that prints the new item review brief on a host, or after it by the human's explicit word).
- **Explicitly not yet run or proven at mission close:** The paid live LLM eval matrix (measuring reviewer `conditional` vs. `changes` calibration on mechanical cases, `atelier-prx5`/`atelier-8e8e` recall guards, and `vacuous-test-review`/active-replay regressions) and real-mission production escape-rate (`caused_by`) tracking are tracked in `atelier-f2ii` (`needs-human`, blocked by `atelier-ck4r`) and deferred until after this mission closes.

## Scope

Items, in dependency order (see `architecture.md` for verified seams and `decisions.md` for settled DACI forks):

1. **Walking Skeleton — `atelier-ds10` (high):** Remove item code/file staleness and keep a narrow post-approval requirements guard (`Goal`, `Done when`, `Scope` + unticked `Done when` box) while preserving `merge.rs::counts()` CI checks and plan-review staleness.
2. **Delivery — `atelier-8y7q` (high, blocked by `atelier-ds10`):** Add item-only `Verdict::Conditional`, conditional merge verification (anchored to the verdict commit, requiring a fix commit strictly after the verdict commit), finding closure display, `approved_at`/`log`/`pace`/`status`/`show` updates, and minimal Desk enum/typegen sync so workspace CI stays green.
3. **Delivery — `atelier-t7ry` (medium, blocked by `atelier-8y7q`):** Surface non-blocking post-approval branch changes in core and CLI (ignoring clean base merges).
4. **Delivery — `atelier-nct8` (high, blocked by `atelier-8y7q`, `atelier-t7ry`):** Support conditional verdicts, discharged findings, and post-approval changes in Desk, T3 extension, `docs/architecture/desk.md`, and `docs/product/desk.md`.
5. **Delivery — `atelier-7mw8` (high, blocked by `atelier-8y7q`, `atelier-t7ry`):** Update item review brief calibration text, Agent Factory skill, `AGENTS.md`, `README.md`, and `docs/` (`product.md`, `design.md`, `product/agent-factory.md`).
6. **Delivery — `atelier-ck4r` (medium, blocked by `atelier-8y7q`, `atelier-7mw8`):** Update eval harness graders and add deterministic fixture-tested conditional-approval scenarios.

Once `atelier-ds10` through `atelier-ck4r` merge, the lead files and merges a closing version-bump and `CHANGELOG.md` rollout item (0.8.0 → 0.9.0) before closing the mission, without pushing a release tag or installing binaries under an active mission.

**Out of scope:**
- Running the paid live LLM eval matrix and production `caused_by` escape-rate tracking (filed outside the mission as `atelier-f2ii`, `needs-human`, blocked by `atelier-ck4r`).
- Adding a new item `Status` or a 4th finding recommendation, or enforcing a mechanical diff-size cap or finding-count cap on `verdict conditional`.
- Allowing `verdict conditional` on mission plan reviews or weakening plan-review staleness (`NotCounted::Stale`).
- Updating other repositories' CI pins (e.g. `astromech` in `atelier-pv58`), installing binaries on hosts, or cutting a release tag.

## Authority

- **Human-only limits:** No new item `Status` or finding recommendation; no allowing `verdict conditional` on plan reviews; no live paid LLM eval runs inside this mission; no pushing release tags, installing binaries over an active mission on a host, or modifying unrelated repositories.
- **Lead authority:** May reshape later items' `Done when` checklists as earlier items land (`roles/lead.md`), settle review disputes within the settled decisions in `decisions.md`, and file follow-up items for discoveries outside scope. Any reversal of a human decision in `decisions.md` returns to the human.

## Result
