# Lead notes

## 2026-12-12, after atelier-8ich

- Plan authorization is a human go-ahead recorded apart from agent review. The Rust rule let two agent verdicts and a merge stand for it. The mission says the human authorizes commitments and agent approval cannot confer human authority. The human can reverse this before cutover.
- `lead` does not check the go-ahead itself. A mission becomes agreed only by merging its branch, so atelier-2463 enforces `authorizePlan` at that merge. One gate is easier to reason about than two.
- atelier-8ich took five review rounds. Rounds 3 to 5 were submitted without a lead ruling, against the round cap. Each round's findings were distinct defects fixed with a regression test, and round 5 confirmed the last, so I let the result stand. The cause was scope: the item carried every lifecycle operation in one change. Later items are briefed to submit narrower slices, and the operations 8ich left are split into atelier-gz5j.
- atelier-gz5j blocks atelier-9gat and atelier-k2if, because the Desk's stop action and the cutover both need drops and the lead's override.
- Round-1 plan reviewers can read each other's committed review file on the mission branch. atelier-svrd's review-before-author-detail procedure should account for it.

## 2026-12-12, splitting atelier-gz5j

- Its implementer measured the work at about the size of atelier-8ich and proposed three slices. I agreed, to keep each review small. atelier-gz5j keeps `set`, `drop` and `close`; its implementer narrows its checklist on its branch before the first review. atelier-xzg8 takes plan amendments and deferred findings. atelier-6tem takes the lead's override and the round cap.
- Both new items wait on atelier-gz5j, since all three edit the same operations module. atelier-2463 waits on atelier-6tem, whose check-naming rule its merge calls. atelier-xzg8 blocks only the cutover.

## 2026-12-12, architectural checkpoint

The human asked for a checkpoint against Kiln while delivery and Desk were unbuilt. A fresh read-only thread (gpt-6.3-astra) verified the three Kiln observations and read the model at 62e8a3e64. What I did with its seven findings:

- Delivery must protect the rule that makes a started base record read as done: written into atelier-2463.
- `next` recommends work the operations refuse, and recommends implementing work that waits on a human: new item atelier-vl73, which also takes atelier-uct9's cause. The round cap's shared condition goes to atelier-6tem.
- Desk and T3 still explain the earlier plan rule: plan standing is extracted in atelier-xzg8 and adopted by clients in atelier-9gat.
- Clients call every done item merged, and a branch-only drop lands in two lists: atelier-vl73 and atelier-9gat.
- Branch ownership and change scope are rediscovered per package: one lookup in atelier-vl73, the change description in atelier-2463, atelier-svrd told to reuse `Git.changedSince`.
- Stage predicates are copied in clients: exported by atelier-vl73, adopted in atelier-9gat.
- A merge proves neither acceptance nor continuing fitness: documented in architecture.md, no new state.

Kept as they are: one owner branch per started item, the v3 reading of history, the earlier-rule exemption for agreed plans, the success criteria and the cutover scope. The idea of one work record shared with Kiln is saved as atelier-z7m8, labelled needs-human, outside this mission.

atelier-vl73 waits on atelier-6tem and atelier-xzg8, which edit the same modules, and blocks atelier-9gat and atelier-k2if. atelier-2463 does not wait on it.

## 2026-12-12, ruling on atelier-svrd at the round cap

Round 3 asked for changes with four fix-now findings. Rounds 1 to 3 each found a new way for `validate` to pass on a stale or branch-chosen policy. The cause is one design flaw: core's session reads configuration from the checkout's HEAD while the workflow package resolves the base separately and patches the disagreements. I rule to fix it at the cause, in two steps, and not to merge past the findings, since they are real ways for a check to pass silently.

1. atelier-lg09, an enabler, moves base resolution into core. Its contract is in architecture.md under "One base". The implementer of atelier-svrd builds it, since it knows the failure cases.
2. atelier-svrd then merges master, deletes `effectiveBase` and `sessionProblem`, fixes 3-wh06.6 in the CLI, and submits round 4.

I did not move `validate` to atelier-2463: guidance needs the same base (3-wh06.6), so narrowing the item would not have avoided the core change.

## 2026-12-12, ruling on atelier-lg09 at the round cap

Round 3 kept one critical finding: discovering unsaved remotes from symbolic `HEAD` refs at any depth let a nested ref invent a remote whose branch became the trusted base. Three rounds found three variants of the same thing, so I rule to remove the discovery instead of ordering it. Remotes are named, not inferred: those `git remote` lists, plus the forge remote the local base's configuration names, read directly even when unsaved. That still covers the case that started this (a fetch straight into `origin`'s tracking refs). A fetch into some other unsaved name is ignored, which is a stated limitation. The implementer fixes it that way and submits round 4.

## 2026-12-12, after atelier-vl73, atelier-7wah and atelier-kw1a

- atelier-g9pl is filed for a hazard atelier-vl73's implementer hit: an operation committed onto a branch whose checkout was mid-merge. It blocks the cutover.
- Who may review a plan amendment stays strict: not the lead, a planner or the human. Nothing records who wrote an amendment, and the lead is a party to the plan.
- `start` now refuses an item whose mission is done, dropped or not agreed, and the lead's override no longer passes a dropped mission. I accept that: reopening belongs to the plan, not to an override.
- I resolved atelier-kw1a's conflict with master in `ts/packages/cli/src/main.ts` myself, keeping both command additions, and merged it without a new review; typecheck and all tests passed first.
- For atelier-9gat: `status --json` should carry the guidance pointers the text output prints. For atelier-k2if: the gardening procedure should name `atelier-next patterns`, and the `latest` implementer and reviewer roles still name the installed tracker's commands.

## 2026-12-12, ruling on atelier-2463 at the round cap

Round 3 left two findings, both in the journal that finishes a merge killed while moving the base under a live checkout. Three rounds found interleavings of that one mechanism. I ruled to fix it in round 4 by removing the journal where possible: move the ref by compare-and-swap when no checkout has the base out, and otherwise let Git own the move with a fast-forward merge inside that checkout after confirming its HEAD is the judged base. If a confirmed earlier finding rules that out, recovery instead judges the checkout's actual index against the before and after trees and refuses anything else. I did not merge past the findings, since both can lose a landed record or staged work. If round 4 finds this code wanting again, merge stops updating a live base checkout at all.

atelier-9gat no longer waits on atelier-2463. The Desk service reads the shared model, which is on master, and `desk/` and delivery share no code. Its stop action's forge half waits on atelier-00p7, and its implementer splits that out if it is not there yet.

## 2026-12-12, second ruling on atelier-2463, and the Desk split

- Round 4 faulted the journal recovery again. A fast-forward inside the base checkout was already ruled out by a round-1 finding (a checkout that switches branch gets the wrong branch moved). I ruled to delete the journal, the recovery and our index.lock handling. The base moves by a local push to the named ref with a lease and `receive.denyCurrentBranch=updateInstead`, so Git updates a clean checked-out base itself, if a bounded experiment confirms it works here; otherwise merge refuses while a checkout has the base out. A dirty base checkout is refused either way, which the Rust tool allowed for non-overlapping edits.
- atelier-9gat became the read-only service. Its slices are atelier-78a5 (T3 threads, sessions, news), atelier-c63p (human actions, record half), atelier-femt (the stop's forge half) and atelier-uzmq (client corrections that tolerate both backends until cutover). atelier-3dnm (Pi and `status --json` pointers) is done.
- For atelier-k2if: the Desk service's stated differences from Rust (times end in `Z`, item `ready` is null, `passed_over` is empty, mission history `action` is the subject's first word, `can_stop` is false until atelier-c63p) each need to be closed by a slice or listed as intended.

## 2026-12-12, atelier-2463 landed in round 5

The base now moves with one local Git push to the named ref, leased on the judged base, with `receive.denyCurrentBranch=updateInstead` passed through `--receive-pack` (`-c` does not reach the receiving side). The journal, recovery and our index.lock handling are gone. Git updates a clean checked-out base itself. A kill inside the push leaves Git's own state and the retry refuses a dirty checkout. The Rust tool also refused uncommitted tracked changes in the base checkout, so the only difference is that an untracked file the merge would overwrite, or one under `.atelier/`, is refused.

For atelier-k2if: merge runs on Linux and macOS only, since its lock is a kernel `flock` through `bun:ffi`.

## 2026-12-12, ruling on atelier-65c9 at the round cap, and further splits

- atelier-65c9's seven findings over three rounds were one defect: a leftover checkout was judged disposable from an earlier or partial read. I ruled to fix it for round 4 with one rule: exactly one function makes the final read of a checkout and returns either the reason to keep it or the whole removal instruction, and a missing tracked file never earns `--force`. Its four deliberate differences from the Rust tool stand, each being the more cautious choice.
- atelier-00p7 was split: it keeps the forge merge and CI on the head; atelier-kv6l takes the settlement refs and atelier-tjyv takes `publish` and the end-to-end test. atelier-szn3 was split: atelier-wee0 took the component-check port, and atelier-2k5x (descriptor validation in `check` and the pre-commit hook, the forecast in `status`) follows it. atelier-c63p was split: atelier-r56m takes answers to needs-human questions.
- Parallel work in the Desk service and in CI routing cost three refused merges (atelier-kw1a, atelier-uzmq twice, atelier-c63p). Each was resolved by its implementer on top of what had landed. The remaining items touch fewer shared files.
- For atelier-k2if, from atelier-wee0: the review brief's component standards, the post-approval notice and `show`/`log --component` are not ported; decide there whether each is ported or dropped. Core's config reader may accept `schema_version = 3.0`; check it.

## 2026-12-12, the last slices landed; what the cutover inherits

All 26 items before atelier-k2if are merged. Rulings since the last entry:

- atelier-kv6l did not push claim refs through the forge. The gap was that merge never validated review findings on the merged tree, and it fixed that. No override lets a merge change a settlement that has landed, not even a typo. I accept both.
- atelier-tjyv kept `publish` and the end-to-end test in one item. `merge` and `publish` get no option for the CI wait, as in the Rust tool.
- The Desk guard controls (`ts/packages/desk/test/controls.ts`) reran the whole suite per guard and took the `ts` CI job past its 20-minute limit. I ruled against raising the limit. Each guard now names its covering test files and reads Bun's JUnit report; the job takes about 8 minutes. Six reviews of that runner each found a way a non-test failure counted as a catch. The sixth (an error from a timer a `beforeAll` sets, thrown while a test runs, is attributed to that test) I accept as documented in the file's header: a named test still fails when the guard is removed.
- I resolved atelier-femt's one-line export conflict in `ts/packages/delivery/src/index.ts` myself and merged it after CI passed, without a new review. Items merged on a conditional approval carried their condition fixes without a further round, as `atelier status` counts.

For atelier-k2if, in addition to the earlier "For atelier-k2if" lines in this file:

- Removal order, proved by atelier-szn3: first a merge that only deletes the two Cargo merge checks from `.atelier/config.toml`, then the merge that removes the Rust workspace. The old tool must be able to land both.
- Decide, for each, port or drop, and list the result: the pre-commit hook and its record rules (only the descriptor rule is ported, as `check --staged`); the review brief's component standards; the post-approval notice; component lines in `show` and `log --component`.
- Remove the client fallbacks that tolerate both backends (listed in atelier-uzmq's Report and `pi-extension/README.md`). Pi calls `atelier`, not `atelier-next`, until this item.
- The `ts` CI job builds the Rust baseline for parity tests. Keep the recorded parity evidence readable after the Rust build is gone.
- Guard-removal controls for delivery cleanup (atelier-65c9, about 9 minutes) and for `publish` (atelier-tjyv, a script that was never committed) are not in CI. Commit and run them, or list them as not rerun.
- `setup` is not in the end-to-end test (`ts/packages/cli/test/e2e.test.ts`); the rehearsal must cover it.
- Known limits to list in the upgrade notes: merge on Linux and macOS only; an untracked file under `.atelier/` or one the merge would overwrite is refused; a hand-written item from a finding without the "Taken from deferred finding" line is not tied to it; a claim pushed between the merge's reread and the forge's merge call is not seen; the Desk page has no retry button for a pending stop; an answer on a backlog branch gets no pull request; any local process can act as the human (atelier-kmb9, a human decision).
- One intermittent delivery test failure seen during atelier-65c9 was never identified and did not recur in 11 runs. The `extension` job timed out once (`thread-b scanned`) and passed on rerun. Report either if it comes back.

## 2026-12-12, the cutover split

atelier-k2if's implementer split it: atelier-43ls (build, install command, release workflow without tagging), atelier-dmqp (client fallbacks), atelier-b5ms (port or drop each remaining Rust behaviour, evals, controls), atelier-nuag (the Cargo merge checks, done), atelier-zsqd (remove the Rust workspace), atelier-wlkl (reconcile Rust-era backlog items). atelier-k2if keeps the rehearsal, evidence, upgrade notes and the comparison with atelier-vl73's cases, and waits on atelier-zsqd.

Rulings:

- atelier-zmho (rewrite the Agent Factory skill and the workflow parts of `AGENTS.md` for the Bun commands) leaves the mission and waits on atelier-en75. The skill is linked from this repository into every project on the host, and the hosts run 0.10.0 until a human installs the new tool, which this mission may not do. Until then the skill and `AGENTS.md` keep the commands 0.10.0 accepts. The mission's Result lists this as not done.
- Where the Bun tool's commands differ from the forms the current skill names (`start --mission`, `start --backlog`, `new` printing the commit command), atelier-43ls accepts the old form when it means the same thing and otherwise refuses it naming the replacement. No silent difference.
