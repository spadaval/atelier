# Mission `atelier-8sic` lead notes

## 2026-12-08: rulings as `atelier-g0o7` landed

The implementer of `atelier-g0o7` raised three readings of `architecture.md`. All three stand as implemented, and `architecture.md` now states the first two as rules.

1. **Per-check `paths` is a true narrowing.** A component check with `paths` runs only when one changed path both touches the component and matches the check's `paths`. Reason: the item and the architecture both call it narrowing, and it keeps one mental model (a component is touched, then its checks are narrowed). The cost is that a `paths` glob outside the component never matches; the remedy is to add that path to `watch`.
2. **Two unnamed root checks with an identical `run` stay allowed.** Reason: configs written before `name` existed may hold them, and the mission promises that repositories which have not opted in behave identically.
3. **The temporary merge guard refuses every merge**, records merges and `publish` included, while the base sets `components = true` or a root check sets `cwd`/`paths`, and `ATELIER_SKIP` passes it. Reason: it matches how an older binary refuses such a config outright, and the skip lets a lead merge the revert of a premature opt-in. `atelier-wtdg` deletes the guard.

Round 1 of `atelier-g0o7` deferred one finding (1-ur0u.4, index discovery accepting a symlinked descriptor). I had it fixed in round 2 because it was a few lines in a file already being changed.

## 2026-12-08: rulings on `atelier-s74c`

Three review rounds. Every finding came from one gap: the architecture did not say what makes a component the same component across the base tip, the fork point, the reviewed commit and the head. I ruled it in three parts (A, B and C in `architecture.md`, "Component identity across revisions") instead of having each reproduction patched. C completed B, which had said "touched at `review.commit`" without saying against which catalog.

Also accepted: `PostApproval::Compared` gained an `entered` field, which needed a `..` in the Desk's match in `crates/atelier-desk/src/read.rs`, outside the item's Scope, to compile; a component with no `lifecycle` prints no lifecycle word; the policy-edit notice lists only files that existed at the fork.

## 2026-12-08: rulings on `atelier-wtdg`

Accepted as implemented: the merged tree's descriptors are validated on every merge, even with `components` unset; a named root check is skipped only by its `name`; `ATELIER_SKIP` needs a space or the end after the check's colon (a behaviour change, for the changelog); when a skip passes a failed `setup` the component's checks are reported as not run; a moved component runs from its new directory; an unnamed root check whose `run` equals a component identity is refused.

A read-only second opinion (GPT-6.2 Astra) on "can a check that should run be skipped, or the output say something untrue" confirmed the formal review's four round-1 findings and added four, which I directed as fixes: refuse a descriptor under `.atelier/`; refuse a check directory that resolves outside the merged checkout; report "did not run" separately in the commit message; refuse globs that can never match. I declined one: changed paths are decoded lossily before matching, so a `?` over a non-UTF-8 byte could miss. The component's directory still matches, and the fix would move every matching signature to bytes.

**Skip naming bounced twice, so the contract is now written once.** Round 1 found that one reason could excuse two checks. My first ruling (an occurrence inside a longer identity does not count) was a patch on a per-identity substring search, and round 2 found two more bypasses in it: partially overlapping identities, and a longer identity that made a shorter one impossible to name. The cause is that judging each identity separately against free text cannot be made unambiguous. The ruling in `architecture.md` section 4 replaces it with one left-to-right read of the reason that takes the longest identity at each boundary and resumes after its colon. The round-2 choice that a longer identity's text shadows a shorter one wherever it appears is withdrawn.

Legacy output wording is chosen from the policy (no `components`, no root `name`, `cwd` or `paths`), not from what one merge selected.

## 2026-12-08: `atelier-wtdg` landed after three rounds

Round 3 was a conditional approval; its one condition (a message that said a renamed component's descriptor path had disappeared) was fixed before the merge. The reviewer ran 1,408 generated hint and catalog cases against the left-to-right skip rule and found no break.

One more ruling, made when merging `atelier-s74c` into the branch showed a rename-plus-reused-name branch was refused as two components of one name: a base component counts as kept only where the merged tree has the same name in the same directory (`Catalog::merging`). A branch that renames a component in place therefore runs its own descriptor's checks, not the base's. Accepted, because section 4 already lets a branch drop a base component's checks by deleting or moving its descriptor, the drop is reported in `status`, `merge` and the commit message, and the review brief shows the descriptor edit. An edit that keeps name and directory still runs the base's checks.

Pace so far: 8 rounds for 3 items. The extra rounds on `atelier-s74c` and `atelier-wtdg` all traced to two contracts the plan left unstated (component identity across revisions; how a skip reason names a check). Both are now written in `architecture.md`, and the briefs for the remaining items name which existing function answers each question so nothing is computed twice.
