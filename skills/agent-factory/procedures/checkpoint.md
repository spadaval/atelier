# Mission Checkpoint

A mission checkpoint is a fresh-eyes assessment of a running mission against
its original intent, current reality on the base, and remaining work. A lead
deep in execution builds sunk-cost bias and context rot; a fresh thread
(ideally from another lab) steps back, checks what is actually working versus
what is drifting, and recommends concrete course corrections.

## Modes and Authority

- **Advisory (default):** Run read-only and return the assessment to the lead.
  The lead applies changes inside `Authority` (reshaping, reordering,
  splitting, or dropping items; updating `architecture.md` or `decisions.md`)
  and escalates anything outside `Authority` to the human via `needs-human`.
- **Lead refresh:** When the current lead is context-degraded or stuck, the
  fresh thread runs this assessment, then takes over the mission with
  `atelier lead <mission>` on a backlog branch and retires the old lead.
- **Human-invoked:** The human may ask a fresh thread to run a checkpoint on
  any live mission for an independent briefing without interrupting the lead.

## Read Order (Avoid Anchoring)

Follow this order strictly — reading execution notes first anchors you on the
sunk path:

1. **Intent first:** Read only `.atelier/missions/<id>/mission.md` (`Why`,
   `Outcome`, `Success criteria`, `Authority`) and `design.md` if present.
   Restate in three lines who this is for, what must be true at close, and
   what is explicitly out of scope.
2. **Measured reality second:** Inspect what actually works on the base at
   HEAD today — run the key tests, build, or user-facing commands and read the
   wiring of the core paths. Judge what runs, not what item checkboxes claim.
3. **History and remaining plan third:** Now read `atelier show <mission>`,
   `atelier log <mission> --summary`, `atelier log <mission> --all`,
   `notes.md`, `architecture.md`, `decisions.md`, disputes
   (`atelier list --disputed --mission <id>`), skips, and the remaining open
   items.

## Judging Drift vs. Honest Work

Slow progress on hard core work is not drift. Name drift only with concrete
evidence (item IDs, commits, review rounds, or observed failures):

- **Fix-on-fix loops:** New items or repeated rounds fixing defects introduced
  by earlier items in the same mission.
- **Repeated friction on one seam:** Rising review rounds or recurring
  findings on the same module, contract, or fixture.
- **Risk pushed to the end:** The hardest `Success criteria` or core
  end-to-end integration seam still unbuilt or unproven while easier items
  keep landing.
- **Stale assumptions:** Unverified `Assumption:` entries in `architecture.md`
  that later items quietly depend on, or code diverging from documented
  contracts.
- **Scope or quality erosion:** Work creeping past `Outcome` or `Authority`,
  or merge checks being skipped repeatedly.

## Guardrails

- **`on track` with no changes is a good verdict.** Do not invent tidy-up
  items or recommend refactoring already-merged code unless it actively blocks
  `Outcome` or `Success criteria`.
- **Cap recommendations at three.** Rank by impact on reaching `Outcome` and
  name the exact item ID, criterion, or document each move changes.
- **Respect Authority.** Never recommend silent changes to `mission.md` or
  `design.md`; if `Outcome`, `Success criteria`, or `Authority` no longer
  holds, return `needs human`.

## Output Format

Keep the assessment concise (roughly 40–50 lines):

```markdown
## Checkpoint: <mission-id>
Verdict: on track | course-correct | refresh lead | needs human
Intent: <2–3 lines restated from mission.md>

### Success Criteria vs. HEAD
| Criterion | State | Evidence at HEAD |
| --- | --- | --- |
| <criterion> | verified / in progress / at risk / untested | <command, file, or gap> |

### What Is Working / What Isn't
- Working: <concrete progress, pace, or verified seams>
- Not working / drift: <item IDs, rounds, skips, or failed checks>

### Next Moves (max 3)
1. <action: shrink/rewrite <id>, reorder, split enabler, drop <id>, update architecture.md, refresh lead, or escalate to human — and why>

### Do Not Revisit
- <settled decision or dead end the lead should not re-litigate>
```
