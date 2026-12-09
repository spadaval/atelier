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

## 2026-12-08: rulings on `atelier-nxxq`

Two rounds. Accepted as implemented, and now in `architecture.md` ("Landed: `atelier-nxxq`"):

1. **A merged item's merge is found by its `Atelier-Merge:` trailer**, not by matching merge subjects. An item merged before the 2026-11-11 cutover has no footprint: no `Components:` line and no place in `log --component`. Here that is 194 of 316 items. Reason: subject matching is title matching, and a wrong footprint is worse than none.
2. **`show` and `log --component` read different catalogs for a started item.** `show` follows ruling A and lists a component the branch adds; `log --component` reads the base tip's catalog alone and refuses that name until it lands. Reason: a filter needs one set of names for every item it walks.
3. **`affected`'s `Components:` line follows ruling A**, so a component the branch deletes or moves is listed beside its `Not run:` line.
4. **A backlog or mission branch has nothing to forecast**, and `affected` says so with exit 0, since `merge` runs no merge check for one.

Round 1 found one thing: `affected` decided "is this a records branch" its own way, from a file in the checkout. The fix was to call `commands::records_branch`, which `merge` and `submit` use, and I had the implementer check every other decision on `affected`'s path for a second answer. None was found.

## 2026-12-08: rulings on `atelier-8zsg`

1. **`roles/reviewer.md` is unchanged, against my own brief.** I asked for a paragraph telling reviewers to read the Component standards section. `docs/product/agent-factory.md` forbids adding review guidance without eval evidence, and the implementer raised it. The guidance lives in the brief `atelier review` prints, and the new `component-standards` eval scenario is there for a later with-and-without comparison.
2. **The skill names neither new command.** `skills/agent-factory/` is live from `master` on this host while installed binaries are 0.10.0, so it says only what is true on both.
3. **The descriptors do not copy `scripts/ci-jobs.sh`'s `rust` catch-all.** A path outside every component (`scripts/x.sh`, `.atelier/workflow.yaml`, a CI workflow file) touches no component. `atelier-cli` and `atelier-desk` watch `crates/atelier-core/**`. No merge checks on `desk`, `t3-extension` or the evals, since none is fast enough to match today's `config.toml`.
4. **`agent-factory-evals` does not watch `crates/**`.** Round 2 asked; I ruled no. Its test needs a built binary and is not a merge check, so the watch would only widen the review brief. The Report records the gap.
5. **An unqualified "the base decides a component's checks" was found stale in the docs in round 1 and again in round 2.** I stopped line-by-line fixes and had the implementer search the whole change for every statement of who decides checks or standards, check each against the three cases, and list them in the Report. The promise itself is the human's to revisit: `atelier-w3cd` (`needs-human`) asks whether a branch should be able to drop a component's checks by deleting, moving or renaming it, which the shaping brief said it could not and the agreed architecture allowed.

## 2026-12-09: `atelier-8zsg` reached the round-3 cap; ruled to fix

Round 3 confirmed the fix for the base-authority row and asked for changes on one new finding: three summaries in `docs/product.md` and `docs/design.md` said every configured check runs when components are off, which root `paths` made untrue. I checked it and it holds. Ruling: fix it and submit round 4. I did not merge past it, because the fix is three sentences and a documented rule the binary does not follow is what this item exists to prevent.

All three rounds found the same kind of thing: a short summary, written before or early in the mission, of a rule that the feature changed and that is stated correctly in its own section. Each fix came with a wider search (stale sentences in round 1, who decides checks and standards in round 2, what depends on `components = true` in round 3). The lesson for a later documentation item is to delete asides that restate a rule and link to the one place that states it.

## 2026-12-09: `atelier-8zsg` and `atelier-w9aa` landed; closing

Round 4 of `atelier-8zsg` approved with no finding. The implementer's read of everything tied to `components = true` had corrected seven more sentences than the three the reviewer named.

`atelier-w9aa` took one round, a conditional approval with three wording conditions, all fixed. Its implementer found a compatibility break the plan and I had both missed: a root check with an empty `run`, or two unnamed root checks whose `run` differ only in whitespace, were accepted by 0.10.0 and make 0.11.0 refuse the config. It comes from validating identities in their one-line form (`atelier-wtdg`). I accepted it as shipped: the configs are degenerate, no repository under `~/projects` on this host has one, the changelog's first upgrade step says to look, and the reviewer advised the same. It contradicts the criterion that repositories which have not opted in behave identically, so the Result says so to the human.

Filed at close: `atelier-4gdy` (the same two rules are missing from `docs/product.md`) and `atelier-qnjx` (choose CI's jobs with `atelier affected`, blocked by `atelier-oz72`). `atelier-oz72` now carries the recommendation on the root checks.

The plan's disputed finding 1-846q.1 (drop the `.git/` cache, which a reviewer measured as saving about 20 ms on the largest repository here) stays declined: the cache was the human's choice in `decisions.md` Fork 5, and it shipped keyed by cache version and tree. The measurement is in the Result for him, as the planner promised.
