# Atelier: product specification

This page says what Atelier is for and what it does. How it is built is in
the [design record](design.md), which also lists what was tried and removed.
The human set the direction in conversation on 2026-11-09 after an assessment
of the project (`/var/tmp/atelier-assessment/reports/`). The tool was
rewritten to this page, and every repository on this host moved onto it on
2026-11-11.

On 2026-11-13 the human set a second direction, the branch model of mission
atelier-to83: only a merge writes the base, and every change, code or
records, is made on a branch. This page describes that model before the
binary has it. The mission's items bring the binary to this page, and until
each has merged, the part of the page it covers is ahead of the code.

On 2026-12-11 the human set a third direction, mission atelier-lbf7: a
replacement in TypeScript, built from `ts/` as `atelier` and `atelier-server`
(installed beside, not over, the Rust tracker until the cutover), with
guidance served by the tool. The product
thinking below ("Why", "Principles", "Words") states the decisions of that
direction. The command, merge and component sections were written for the
Rust tracker the hosts still run (0.10.0). Where the Bun build behaves
differently, [`rust-differences.md`](rust-differences.md) lists it and is
right, and `ts/README.md` is the replacement's reference. Commands the Bun
build refuses are marked here.

The Bun build also includes an opt-in programmable workflow layer (mission
atelier-ghx8): `@atelier/workflows` (`.atelier/work/` YAML + Markdown records)
and `atelier eval` (running caller-specified TypeScript against the accepted
base's trusted `atelier.ts`). Ordinary v3 commands read the project's policy from
`atelier.ts` ([Configuration](#configuration)) and not its workflows, and do not
read `.atelier/work/`; see `ts/README.md` ("Project workflows and `atelier eval`")
and `ts/packages/workflows/README.md`.

## Why

The assessment found that independent review catches real bugs (39 of 100
sampled fix-now findings in four product repositories) and that the machinery
around it cost more than it returned. 75% of commits touched only tracker
records. 38 of 50 sampled refusals were an agent tripping over the tool, not
the tool stopping a mistake. The human asked "where are we?" 31 times in a month.
About 85% of the items finished since the October rebuild were Atelier working
on itself.

The cause was one gap. The tool had gates but no map: it did not know which
thread was asking or what stage the work was in, so an agent found its place
by running a command and reading the refusal.

The goal since 2026-12-11 is wider. Atelier should let one person and a team
of agents discover what is worth building, deliver it with independent
review, and keep the project easy to improve, across many changes and many
generations of agents. Agents are engineers: they can originate an idea,
question a request or another agent's design, and see the work through. The
human owns the product and the risks worth taking, and their attention
belongs at the consequential decisions, not at navigating the tracker.

## Who it is for

The human, on two Linux hosts that both run T3 Code:

- **Home:** Claude, Codex and Grok agents; GitHub with Actions.
- **Work:** Codex agents only; GitHub without Actions or any other CI.

It is not designed for a second user. Backward compatibility with the old
tool's records and commands was not a goal: the cutover converted the records
once.

## Principles

1. **Purpose.** Agents produce correct, high-quality code with as little
   overhead as possible. Nothing else is sacred.
2. **Act, and make it easy to revert.** Nothing waits for a person to
   approve it. Agents decide, ship small changes a revert undoes, and tell
   the human what they did. They ask first only before a step a revert
   cannot undo: lost data, money spent, credentials, or anything sent
   outside. The effort an approval would cost goes into making changes easier
   to undo. The human owns the product's direction and gives it in
   conversation, above all while a mission is planned. They never have to ask
   where things stand, and can redirect or stop a mission at any time.
3. **The tool owns order and flow.** The lifecycle is in the binary. Each
   command says who may run it, and `status` tells each thread what it holds
   and what comes next.
4. **Roles in tension.** A lead owns its mission's technical outcome and
   can change the route to it, an implementer gets one change right, a
   reviewer comes fresh. By default no thread holds two of these on the same
   work; a lead that takes an item over says why.
5. **Independent review is the default.** Rounds of review are not a cost
   to cut. Records and relays are. That the human liked an idea does not
   show it works, so it still needs the evidence. A lead is responsible for
   finishing its mission and may merge past a review, with its reason on
   the record and never silently.
6. **Trusted agents.** Show state before refusing. A refusal names the way
   out, and the way past: every rule can be skipped on purpose, with a
   reason.
7. **Records live with the code.** They are Markdown in the repository, on the
   branch that does the work, and each kind earns its place. The base holds
   what was agreed and what was finished, and only a merge writes it.
8. **Judgment in guidance, procedure in the tool.** Guidance says how to
   decide and Atelier says what to run. The replacement serves its guidance
   itself, as roles (a responsibility), procedures (how to approach a
   problem) and standards (what good work looks like), and each command
   points at the one that fits the moment. A role says what to weigh and
   names no tracker step, so it reads the same on a throwaway experiment;
   the steps of a tracked assignment are the procedure beside it. A project adds its own under
   `.atelier/guidance/`. It can also put its own role or standard in place of
   a bundled one, by naming the address in `guidance.replace` in
   `atelier.ts`, and take that back by removing the line. It
   cannot replace a procedure, which holds the rules of tracked work, and a
   branch cannot replace what its own review reads
   ([how, with an example](../ts/README.md#replacing-a-bundled-role-or-standard)). `atelier guide` also works where there is no
   project.
9. **Hooks guard, commands act.** Agents use Git for what Git does: branches,
   commits, pushes. A rule about a Git action is checked by a Git hook, where
   the action happens. A command exists only to do what Git cannot: write a
   record, print orientation, or run the forge's steps. No command exists
   only to check.
10. **Ownership outlasts a mission.** Product management and gardening are
    continuing responsibilities, not stages. A product manager investigates
    real use and makes an independent case for what to build next, retiring
    features included. A gardener looks after the team's ability to do that
    work. Both plan with the same procedures as a lead, carry changes through
    ordinary items, and file follow-up items to check later whether a change
    paid off.

## Words

Each word has one meaning in the CLI, its help, the docs and the guidance.

| Word | Meaning |
| --- | --- |
| Mission | A batch of related work the human hands to agents to run unattended. It has an outcome, limits on what agents may decide, and an end. A theme with no end is a label. |
| Plan | What a mission's independent reviewers examine: the Why, Outcome, Success criteria, Scope and Authority sections of `mission.md`, the documents beside it other than `notes.md`, `architecture.md`, `decisions.md` and its reviews, and, until the plan has merged, the mission's items. Nothing called a plan is stored. |
| Proposed | A mission whose record says `open` and is read from a branch that has not merged. It is shown, never stored. |
| Agreed | A mission whose record is on the base. Its plan has merged. |
| Branch | Where a thread's changes live until they merge. There are three kinds, named by convention: an item's ID, a mission's ID, and `backlog/<slug>` for record changes tied to neither. |
| Item | One change, on one branch named for the item, with one review boundary. An item that is never started and has no files to change is closed with a written result, and that record change merges like any other. |
| Review | One reviewer's examination of one commit: a summary, findings and a verdict, in one file. |
| Round | The reviews of one submission. For a proposal, round 1 stays open until two independent verdicts count. |
| Finding | One problem in a review, with a recommendation: fix now, defer or no action. It is named by its review and its number, as in `2-m2bn.1`. |
| Verdict | A review's conclusion: approve, changes, or, on an item's review alone, conditional: approved once the implementer fixes each fix-now finding the review leaves open, with no second round. |
| Open | Nobody has started this item and it is not ended. An item is open from the moment it is filed and needs no approval to exist or to start: the judgment is made when someone picks the work up. |
| Thread | The T3 Code thread that holds a role. Records store its ID. |
| Role | The responsibility a thread carries. Lead, implementer, reviewer and planner come from the command a thread enters with; `start --mission` (`plan` in the replacement) makes it a planner of the mission. Product manager and gardener are continuing responsibilities a thread takes on from its task, with no record of their own. |
| Procedure | How to approach a kind of problem, such as planning, a design-first review, a checkpoint or a gardening investigation, or the steps of a tracked assignment, such as `procedure/implementation`. Any role can use one. Using one adds no status. |
| Standard | What good work of one kind looks like, such as a plan, or `standard/engineering`, the judgment every role shares. |
| Product manager | Whoever investigates how the product is really used and makes an independent case to the human for what to build, change or retire. Its work shows up as items, plans and recommendations. |
| Gardener | Whoever keeps the team able to do future work: the repository easy to navigate, change and validate, and the redesigns that need the human's taste brought to them. Both workflows serve one `role/gardener` and differ in `procedure/garden`. In `latest` a gardener follows an investigation from an observation to its cause, files the work as ordinary items, and files a follow-up to check that it helped. In `default` a run is the implementer of an item labelled `garden`, whose Report is its one page, and its proposals are ordinary open items. No command is reserved for either. |
| Checkpoint | An independent assessment of a running mission by a fresh agent, the architect, who forms a view from the intent and the running system before reading the history. The lead answers it. It adds no status and does not change the lead. |
| Status | A stored field on a mission or item, set only by the command that performs the action. |
| Done | The recorded result of the work: an item whose branch merged or that was closed with a written result, or a mission closed with its Result. It is not "merged" alone and not "accepted": independent verification of an outcome and continuing fitness are separate claims. A check on real outcomes after release is an ordinary follow-up item. |
| Record-only change | A branch every one of whose changed paths is under `.atelier/` and which adds no mission and changes no plan. It merges once `atelier check` passes on the merged tree. |
| Check | `atelier check`, which the Git hooks and CI also run, or one of a project's configured merge checks. |
| Skip | Going past a rule on purpose, with `ATELIER_SKIP="<reason>"` set for one command. |

"Approve" means only a reviewer's verdict. The human approves nothing: a
mission's direction is given in a conversation with them while it is
planned, and its Why says so. An old plan may hold a line under
`## Authorization` from the twelve days when plans needed a recorded
go-ahead; it reads as any other text.

## Branches

Only a merge writes the base. The base is the agreed backlog and the history
of finished work. A branch is work in motion, with its own records, held by
one thread. Nothing is committed on the base directly, so Atelier works on a
repository whose base is protected, where the forge refuses every push to it
but its own merge of a pull request.

Every change a thread makes, to code or to records, lives on a branch that
`start` makes. There are three kinds:

| Branch | Holds | Made by |
| --- | --- | --- |
| `<item-id>` | One item's code and records, plus other items any thread files or updates on the branch | `start <id>` on an open item, or `start --new` |
| `<mission-id>` | A new mission's plan, its reviews, its items until the plan merges, and other items filed or updated on it | `start --mission "<title>"` |
| `backlog/<slug>` | Record changes tied to no started item and no proposed plan: filing by a thread that has no branch, changing an item, dropping one, started or not, leading, closing or stopping an open mission, a lead's notes, and an amendment of an agreed mission's plan with its plan reviews | `start --backlog <slug>` |

`atelier.ts` may set one branch prefix, such as `x/`, for a host whose
forge has a naming rule. It applies to all three kinds: `x/<item-id>`,
`x/<mission-id>` and `x/backlog/<slug>`. Without one, branches are named as
above.

A branch merges on what it holds, whatever its kind:

| A branch that | Needs before it merges |
| --- | --- |
| Changes code: any path outside `.atelier/`, `atelier.ts` among them | An independent review that approves the item, with CI passing on its head and the item's Goal, Ready for review and Scope as approved |
| Adds a mission | Two completed blind round-1 verdicts from distinct non-planners and an answer to every round-1 fix-now finding |
| Amends an agreed mission's plan | One completed independent verdict on the amendment and answers to its fix-now findings |
| Changes only records, and no plan | `atelier check` passing on the merged tree |

`merge` applies every row a branch's contents meet, and `atelier check` on
the merged tree is always one of them. A code review is an item's, so only
an item's branch may change code; code on any other branch is refused,
naming `start` for an item. A plan's reviews may be on any branch: a new
mission's on its own branch, and an amendment of an agreed mission's plan on
a backlog branch, where the thread that submits it becomes one of the
mission's planners and an independent thread reviews it. An item's branch may
not change a plan, since its reviewer judges the change against the plan;
it is refused, naming the backlog branch an amendment goes on.

Four workflow commands act on Git. `start` makes and claims a branch,
`submit` sends it to review, `merge` lands it, and `publish` commits and
lands backlog records through the same merge path. Record writers such
as `new` and `respond` leave their changes in the checkout.

A branch is claimed by being made. Where a remote is configured, `start`
pushes the new branch before it says it has started, so two clones that
start one item at once cannot both win: one is refused and told which thread
holds it.

`atelier list`, `atelier show` and `atelier-server` read the base and every branch
the convention names, local and fetched, so work in motion is seen from any
clone that has fetched. They say which ref each record was read from and how
long ago the remote was fetched. Commands fetch two things and no more: the
base, by `start <id>` and `submit` to judge an item by it as it is now and
by `publish` to start from the fetched base and by `merge` to read back the
forge's merge; and, by `start`, the branch
whose claim it lost.

A branch ends when it merges. `merge` then deletes it on the forge's remote,
only while it is still at the merged commit, and here, and leaves the
checkout on a detached HEAD at that commit. The next item starts with
`start`: the planning commands write nothing on a detached HEAD, while
`review` and `verdict` work in a reviewer's detached checkout. A commit made
on a detached HEAD that no branch, remote-tracking branch or tag holds is
shown by `status`, and `start` refuses to switch away from it.

After a successful landing, automatic cleanup removes only clean,
unlocked private publish worktrees with matching ownership and landing
evidence, and unused landed Atelier branches. Merge-check worktrees have
targeted cleanup. The caller's checkout and unrelated registrations stay
in place. Explicit `atelier prune` previews additional clean worktrees on
landed Atelier branches or detached at merged commits. `--apply` removes
eligible worktrees and the branches they free. T3 and cache paths, the
main and current worktrees, locks, unmerged work, dirty or unrecognized
ignored files and active backlog branches are protected. Recognized ignored
build output such as `target/` or `node_modules/` can be disposable.

## Lifecycle

### Item

| Status | Held by | Set by | Leaves when |
| --- | --- | --- | --- |
| `open` | Nobody | `new` | A thread runs `start`, once the record is on the base and its blockers are done; or `close` or `drop` runs |
| `building` | Implementer | `start` | Ready for review lines are ticked, the Report is written, and `submit` runs |
| `in_review` | Reviewer | `submit` | The reviewer runs `verdict` |
| `changes_requested` | Implementer | `verdict changes` | Each open fix-now finding is fixed, rebutted or answered not built, and `submit` runs, from round 3 on after the lead rules to fix |
| `approved` | Implementer | `verdict approve` or `verdict conditional` | The merge checks pass on the head, each condition of a conditional approval is fixed in a later commit, and `merge` runs; or a condition is rebutted, or the Goal, Ready for review or Scope changed since the approval, and `submit` runs again |
| `done` | Nobody | The merge of its branch, or `close` | Never |
| `dropped` | Nobody | `drop` | Never |

An item is done once its branch has merged. Where the forge makes the merge
commit, nothing writes `done` into the record: a started item's record
reaches the base only through its merge, so the base's copy of it reads as
done whatever started status it holds ([design record,
Merge](design.md#merge)). `close` writes `done` on an item that was never
started.

An unstarted item is `open`, with no approval between filing and starting.
Work begins because the human, a lead or a plan said so, and nothing starts
an open item unasked. Later work is held back by a blocker. An idea for a
mission is an open item on the base, so the base stays the one list of what
might be done. A record from before 2026-11-22 says `draft` or `ready` for
`open`; both read as `open`, and `show` and `log` still say who made one
ready.

A question is not a status, and no record holds one. The implementer asks
the thread that started it, or an advisor, and writes into the Report
anything the answer changed ([Review](#review)).

### Mission

| Stored status | Set by | Leaves when |
| --- | --- | --- |
| `open` | `start --mission` | Every item is done or dropped, the Result is written, and `close` runs; or `drop` runs |
| `done` | `close` | Never |
| `dropped` | `drop` | Never |

A mission has no status of its own for proposed. What it is depends on where
its record is read from:

| Shown as | Means |
| --- | --- |
| Proposed | Its record says `open` and is on its branch, which has not merged. Its plan is being written or reviewed. |
| Agreed | Its record is on the base: its plan has merged. An agreed mission with a started or done item is shown as "in progress". |
| Dropped | Its record says `dropped`, on the base or on its branch. A mission dropped on its branch is dropped, not proposed, and cannot merge. |
| Done | Its record on the base says `done`. |

Its items merge to the base one at a time, so the base shows a mission in
progress as it is: agreed, with some items done. A mission can be led and
closed once it is agreed. `start` asks of an item's mission only that it is
not dropped, so its items need nothing after the plan merges. Work that
must wait until earlier work has shown what it shows names that work in
`blocked_by`.

`lead` is attribution, not a lock: it names the thread leading the mission
so that `status`, `show` and `atelier-server` can say who it is. It reaches the base
by a record-only change, and a second lead set on another branch loses at
merge as a conflict.

### Two facts that stay separate

| Fact | Meaning | Recorded as |
| --- | --- | --- |
| On the base | Agreed, or finished | The merge that brought it |
| Reviewed | Independent agents examined this text at this commit | A review file |

A new mission can merge when round 1 has two independent verdicts and the
planner has answered its fix-now findings. The merge records the agreement.
No third fact waits on a person.

### When a thread dies

Threads stall and die, and work must not be stranded with them. Any command
that binds a role can take the role over, and says which thread held it:

- `start <id>` on an item that is already started switches to its branch and
  makes the caller its implementer, in whatever status the item is in.
- `review <id>` on a round whose review file has no verdict and belongs to
  another thread makes the caller its reviewer.
- `lead <mission>` makes the caller its lead.
- `submit` on a mission's branch by a thread that is not one of its planners
  adds it to them, and it takes the plan over.

A thread that has ever been an item's implementer can never review that
item, and a planner of a mission can never review its plan. Taking a role over does not erase who held it
before.

Dropping is final, and counts once it is published. Drop an agreed mission
on a backlog branch. An item drop can land with any merging Atelier branch.
Once it lands, the item's `submit`, `merge` and take-over are then
refused, its implementer's `status` says it was dropped and why, and that
`merge` closes the item's pull request. `drop` names the other items that
the dropped branch filed, edited or settled a finding on,
with the commands that carry each over, so none is lost unseen. A started item
may also be dropped on its own branch, which stops it once that commit is
pushed; the base's copy then follows on another merging branch. A proposed
plan is dropped on its branch, which is then pushed and its pull request
closed. Until a drop is published, `status` and `show` say so.

## Commands

Record writers leave the changed files for the agent to commit. A one-shot
`publish` runs its record writer on a private backlog branch, including
when invoked from the base's checkout. `prune` inspects local Git resources
and removes eligible ones only when explicitly applied.

### Anyone

The Bun CLI also opens portable project links with `open <ADDRESS>
--sources FILE [--json]` (atelier-8ic9). From outside Git, read the whole
Markdown file, its unique heading line or a mission body at an explicitly
granted local revision. No folder registration is needed. The binding
grants document access separately from execution trust and the server's
program summaries. See [Portable project links](../ts/README.md#portable-project-links)
for the grammar, revocation and rename repair cost.

| Command | Behaviour |
| --- | --- |
| `status` | Who this thread is, what it holds, what each thing needs, and the next command, with what waits on this thread before anything that does not and the backlog last. Away from an item's branch: where the plan a records branch changes stands in review; what it holds, with the way to the first, in the base's checkout the checkout that has the item's branch or the `git worktree add` that makes one, elsewhere `start <id>`; what the checkout has not committed or pushed, and a detached HEAD's commits that no branch holds. For a mission's lead, next, what waits on it: each finding not built, each item at the round cap, and the handoff for each item that can start now. Then each mission it leads: one line of review pace, with rounds per item, the time a round took and what rounds after the first found, then one line for each item not done, with its status, its blocker or how many, and no holder's thread ID or Ready for review lines, which `show <item>` gives and `status` names. Last, the backlog, without the items of the missions it leads: of the open items `start` would accept now, the 10 most urgent by priority and then ID, or 3 when the thread holds an item or leads a mission, and how many more `list --startable` lists, with none named as the next command, since the thread's task says which to start; one line counting the other open items by what stops them; the items other threads hold; the missions in progress it does not lead; what waits on the human, which is not listed as able to start; and, from 20 eligible branches or 10 eligible worktrees, one line with the counts and the command to inspect them, `atelier prune`. |
| `show <id>` | An item in full, with a summary of each review: its round, reviewer, model, the commit it reviewed and its verdict, and each finding's name, recommendation, state and title. A finding's text is in its review file. For an approved or merged item it lists the paths changed on the branch since the approving review, leaving out what a clean merge of the base brought, and names those it could not compare. For a mission, the whole mission on one page: whether it is proposed, agreed, done or dropped, its outcome and criteria, its items grouped by status with who holds each and what blocks each, what is disputed in it as `list --disputed` gives it, and its reviews by round. Either says which ref the record was read from, and, for a fetched ref, how long ago the remote was fetched. |
| `list` | With no flags, all open work on the base, grouped by mission and then by label, and apart from it what is proposed: missions on unmerged branches and record changes waiting to merge, each with its branch. Narrowed by `--startable` (open and can start now), `--blocked`, `--needs-human`, `--proposed`, `--mission <id>`, `--label <l>`, `--mine` and `--deferred`; `--done` shows finished missions and items instead. `--disputed` lists instead, across open and done items, each open fix-now finding answered `not built`, which waits on the lead, each finding whose Response is `rebutted` with what the next round made of it (kept, withdrawn, fixed, kept at defer or no action, or not yet reviewed), each split plan-review round, and declined plan findings with their reasons. `--mission <id>` narrows the listing. |
| `log` | The history of actions, read from Git, one line each (30 newest first by default, or every action oldest first with `--all`): when, the commit, which item or mission, the action, the thread where the record holds one, what changed, and any rule its commit skipped. For everything, one item, or one mission with its plan reviews and its items, narrowed by `--since` and `--until`. With `--summary`, summarizes merged items in the window (medians and worst items by status, rounds, take-overs, disputes, skips), current open/blocked/deferred counts, and prioritized items for thread reading. |
| `affected [<base> [<head>]]` | Which components and merge checks a change touches, as `merge` selects them, one fact a line: this branch's forecast with no revision, or two revisions compared ([Seeing what a change touches](#seeing-what-a-change-touches)). |
| `docs [--links --sources <file>]` | For each document a component declares: what has changed in the component since the document did, the paths it names that are gone and, with `--links`, the `atelier://` links that lead nowhere. Then [the merged items with no word on usability](#merged-items-with-no-word-on-usability). It reports and never fails ([Documents that may have drifted](#documents-that-may-have-drifted)). |
| `snapshot [--at <rev>]` | The repository's state as one small JSON document, for a reader on another machine: what waits on a person, the missions, what is in review and what can start next, with no record body, review text, lead or checkout path in it. Titles are in it, cleaned only of the path, tailnet and thread forms that `ts/README.md`, "The snapshot", lists beside the schema, so it is as private as the repository's titles. |
| `snapshot --send` | Sends that document, in place of printing it, to the one receiver that a file on the host names, and succeeds only when the receiver acknowledges that repository at that revision. No repository holds the address or the credential. `ts/README.md`, "Sending it", has the file and the contract; `atelier-server` can run it when a repository changes. |
| `respond <finding>` | Answer an open fix-now finding. `--fixed [<commit>]` takes a reachable hash and defaults to HEAD. A conditional fix must follow the verdict commit. Items also accept `--rebutted '<fact>'` and `--not-built '<reason>'` in the Report's `### Responses`. Plans accept `--declined '<reason>'` in `## Plan responses` in `mission.md`. On a backlog branch use `--mission <id>` for an ambiguous review name. The command replaces a previous answer to that finding and commits nothing. |
| `prune [--apply]` | List eligible landed Atelier branches and clean worktrees with reasons for skips. Apply removes the eligible entries. |
| `check` | Validates every record, the checkout's `atelier.ts` with the components it declares, and [the documents they declare](#checked-documents). The Git hooks and CI run it. |
| `new "<title>"` | Writes an open item and prints its path, on any branch `start` made: a started item's, whether the thread implements it, reviews it or neither, a mission's or a backlog branch. The item reaches the base with that branch's merge, is shown as proposed until then, and makes no approval stale. It joins no mission unless `--in <mission>` names one, and nobody holds it. On the branch of an item that is done or dropped, which will not merge, it is refused. A thread with no branch makes one with `start --backlog`. `--from <finding>` makes the item from an unsettled deferred finding of a done item, and marks the finding taken. Both writes reach the base together on any merging Atelier branch. |

A lead or a planner reads where things stand with `show`, `list` and
`status`. Which of these replaced each of the old tool's nine `work` views is
in the design record's [Tried and removed](design.md#tried-and-removed).

### Planner

A planner proposes a mission on its own branch and updates an agreed mission
on a backlog branch. Item updates can travel on any merging Atelier branch.

| Command | Behaviour |
| --- | --- |
| `start --mission "<title>"` | Makes branch `<mission-id>` from the base, writes the new mission's record there with status `open` and the caller as its planner, commits it and pushes the branch where a remote is configured. |
| `start --backlog <slug>` | Makes branch `backlog/<slug>` from the base and pushes it where a remote is configured. It commits nothing, since nothing is claimed. |
| `set <id> ...` | Changes front-matter fields: title, priority, labels, mission, blocked-by, and, on a bug, `--caused-by <item>` for the item that introduced it. |
| `drop <id> --reason` | Drops an open or started item, or settles a done item's deferred finding, on any merging Atelier branch. Drop an agreed mission on a backlog branch and a proposed mission on its own branch. |
| `close <id>` | Ends an agreed mission whose items are all done or dropped and whose Result is written. With a result text, ends an open item that has no files to change. |
| `publish [<command>]` | From any checkout, run `lead`, `set`, `drop` or `close <item> '<result>'` in a private backlog worktree and land through `merge`. On a backlog branch, bare `publish` commits and lands authored records, including batches, `new`, `new --from` and `close <mission>` after writing Result. Follow the printed `publish --resume <branch>` after an interrupted landing. |
| `submit` and `merge` on a mission's or a backlog branch | As for an item: `submit` pushes the branch and opens its pull request, and `merge` merges it once it has what it needs, then deletes it. A merge that drops a started item also closes that item's pull request. The Bun build refuses `submit` here: push a mission's branch and have two independent threads run `review <mission>`; on a backlog branch use `publish`. |

Agents edit the Markdown body of a record directly. They never hand-edit front
matter; `set` and the status commands write it.

### Implementer

| Command | Behaviour |
| --- | --- |
| `start <id>` | On an open item on the base whose blockers are done: creates branch `<id>` from the base, sets `building`, binds this thread as implementer, and pushes the branch where a remote is configured, which is the claim. On a started item: switches to its branch and takes it over. For either, where a remote is configured, it first fetches the base and refuses an item done or dropped there, and after its push looks again. `start --new "<title>"` creates an item on a new branch already `building`, for work the human asked for directly. In the checkout that has the base out, `start` makes the branch without switching and prints the Git command that adds a worktree for it. |
| `submit` | Where a remote is configured, fetches the base and refuses an item done or dropped there. Checks every Ready for review line is ticked, the Report is written, and each open fix-now finding has a response; sets `in_review` and commits the item's directory; opens a new round; prints the reviewer's handoff line. On a branch that proposes or changes a plan, it prints the handoff for the outstanding reviewer or the optional next round. Where a forge is configured it then pushes the branch and opens its pull request, so CI runs while the review does; a push or pull request that fails is a warning, and `merge` does it later. |
| `merge` | Runs the checks below and merges the branch. On an approved item of a mission, the mission's lead may also run `merge` without holding the item or passing `ATELIER_SKIP`; `submit` remains implementer-only. With a forge, the forge merges the pull request, as a merge commit; without one, `merge` makes the merge commit and moves the base locally. If CI has not finished it waits for it, up to 9 minutes, then says "not yet" and is run again later. Once merged, it deletes the branch, on the forge's remote and here. On an item it lists the paths changed since the approving review, as `show` does; that holds nothing. The Rust tool's `--trivial "<why>"`, which skipped review for a change whose correctness is evident from the diff, is refused by the Bun build: have the change reviewed, or, as the mission's lead or the human, pass the rules with `ATELIER_SKIP`. |

### Reviewer

| Command | Behaviour |
| --- | --- |
| `review <id>` | On an item in review: opens this round's review file if it has none and binds this thread as its reviewer, then prints the brief. Run again by the same thread, it only prints the brief. On a mission: opens a plan review for the commit the checkout is at, refused to a planner of the mission. |
| `verdict approve`, `verdict conditional` or `verdict changes` | Validates the review file and writes the verdict into it. On an item it also sets the status. On a mission it changes no status. `approve` is refused while the file holds an open fix-now finding. `conditional` approves an item on condition that each fix-now finding the file holds open is fixed, and is refused with none open, while an earlier round's open finding is not carried, and on a plan review. The reviewer commits the file with Git; a plan reviewer also pushes it to the branch it reviewed: the mission's branch for a new plan, the backlog branch for an amendment. |

### Lead

| Command | Behaviour |
| --- | --- |
| `lead <mission>` | Writes this thread as lead of an agreed mission, and prints where each item stands and which need a thread. The lead commits it on a backlog branch, and it reaches the base as a record-only change. |

### What `status` prints

```text
You are the implementer of atelier-06jc (thread <thread>).
Item: .atelier/items/atelier-06jc/item.md
Title: Put open findings in full in the review brief
Status: changes requested in round 2
To return it to review:
  [ ] Finding 2-m2bn.1 (fix now): the brief omits Scope when the item has no parent
Answer each finding with `atelier respond`, which writes its line under `### Responses` in the Report: ...
Then: atelier submit
```

It lists only what is not met: a finding already answered is not shown. A
Ready for review line that wraps over several lines of the record is shown whole; a
wrapped line that begins `#123` is text, not a heading. It
gives the round of an item in review or with changes requested. A line
under `### Responses` in none of the three forms is listed with the forms,
whatever the item waits for, and is never read as an answer. A finding
whose rebuttal a reviewer kept says the rebuttal has had its one try. A
finding answered `not built` stops the merge until the lead rules, and
`status` says how the lead rules. When round 3 or later asked for changes
it says the 3-round cap is reached and gives the lead's rulings in place of
`Then: atelier submit`, and the lead's `status` gives them too. On a branch
that proposes or changes a plan it gives where that plan's review stands,
including missing verdicts, unanswered findings and when it can merge. On
an approved item it names, before `Then: atelier merge`, the merge checks
the branch's changed files select, which `merge` will run on the merged tree,
the checks it skips, and any base component whose checks will not run
because the branch deleted or renamed it
([Which checks a merge runs](#which-checks-a-merge-runs)). It does not say
when they last passed, since nothing records that. On any item you hold whose
change touches [a component people use](#components-people-use), it says what
to run before the change lands.

Away from an item's branch, a mission's lead reads first what waits on it,
then its missions one line an item, and the backlog last:

```text
You are thread <lead>, on the base branch main.
Nothing in the missions you lead waits on you now.
Holder, blockers, Ready for review: atelier show <item>.
You lead mission hub-v2-bg14: Ask the human early: rubrics, check rows, builds to look at, and a decision in the browser
  Review pace: 22 rounds for 11 items, 2.0 each; a reviewer took 15m a round at the median, 31m at most; from one verdict to the next took 55m at the median, 1h 22m at most; later rounds found 6 new findings, 0 to fix now.
  hub-v2-aohy (building): Take one cell of the sorting hall to the human's decision on the running Hub
  And 11 done.
The backlog, which waits on nobody in particular:
Can start now:
  hub-v2-cram (medium): Bound what a model can make the 3D viewer decode
```

A reviewer's time runs from its review's opening to the commit that wrote its
verdict. For each round after the first, the time from one verdict to the
next runs from the latest verdict of an earlier round to this round's, so it
holds the implementer's fixing and the wait as well as the review: what a
later round cost the mission. A finding is new when it carries no earlier
one. A lead's
`status` of a twelve-item mission stays under 2 KB.

On an item's branch, a thread that holds nothing on the item is offered the
take-over, and a reviewer whose review is done is told to stop. The lead of
the item's mission is told it leads the mission, is offered `atelier merge`
once the item is approved, and is offered no take-over. In
a Git checkout with no `.atelier/`, `status` says this is not an Atelier
repository and exits 2.

A thread that runs another role's command gets one line back and no change:
"You are the reviewer of atelier-06jc. Reviewers run `review` and `verdict`."

### Handoff lines

Atelier never starts an agent. Whoever holds the status starts the next thread
with the harness's own tool, using a line the tool prints:

- `submit` prints "A thread that did not write it reviews it; give it this
  task and nothing else.", then "Task: In <path>, run atelier review
  atelier-06jc and follow what it prints." `<path>` is the checkout on the
  item's branch, where `review` runs: a new thread often starts in the main
  checkout. The task has no backticks, which an agent pasting it into a
  double-quoted shell argument would run as a command.
- `procedure/implementation` and `procedure/lead` say that starting the
  thread is the reader's own job, and how each harness does it. A Claude Code
  subagent carries its parent's identity, so it cannot review its parent's
  item; a Codex subagent has one of its own ([design record, Threads and
  roles](design.md#threads-and-roles)).
- A Codex thread starts a subagent only when its user, an `AGENTS.md` or a
  skill asks (atelier-5zmb). A repository that Codex works in says so in its
  `AGENTS.md`: "Start a fresh agent for each handoff Atelier assigns to
  another thread."
- `lead` prints one, with a `start` task for each item that can start now,
  and the lead's `status` repeats it.

## Records

```text
atelier.ts                the project's policy (see Configuration)
.atelier/
  missions/<id>/
    mission.md
    design.md             optional
    architecture.md       optional; living technical map, not part of the plan
    decisions.md          optional; living DACI tradeoffs and decisions, not part of the plan
    notes.md              optional; the lead's notes, not part of the plan
    <other documents>     spikes, comparisons, mockups
    reviews/1-k3fa.md     plan reviews
  items/<id>/
    item.md
    reviews/1-x7qd.md 2-m2bn.md
    artifacts/            validation screenshots and transcripts
```

| File | Front matter | Sections | Written by |
| --- | --- | --- | --- |
| `mission.md` | status (`open`, `done` or `dropped`), labels, lead thread, planner threads, created_at | Why, Outcome, Success criteria (optional), Scope, Authority, Plan responses (when needed), Result | The human's direction, recorded by the planner, whose Why says whose direction it is; the lead writes Result |
| `design.md` and other documents | none required | Shape, Design, Sizing, Derisking, Risks and unknowns | Agents |
| `notes.md`, `architecture.md`, `decisions.md` | none | Free text (notes, living contracts, DACI decisions) | Agents / the lead |
| `item.md` | status, mission, labels, priority, blocked-by, caused-by, implementer threads, trivial, and in an old record who made it ready | Goal, Ready for review, Scope, Report (with Validation and Responses) | The planner writes the definition; the implementer writes the Report |
| `reviews/<round>-<suffix>.md` | round, commit reviewed, reviewer threads and model, verdict | Summary and limits, then one heading per finding with its recommendation | The reviewer |

Atelier removes trailing spaces and tabs on each line and blank lines at
EOF when it writes Markdown records. Nonempty files end in one newline.
`submit` and `publish` also trim the branch's changed records under
`.atelier/`. `verdict` limits normalization to records it writes.
Unrelated legacy records keep their bytes. Trimming alone preserves an
approval of the item's Goal, Ready for review and Scope.

Write conditions the implementer can verify before running `submit` under
`## Ready for review`. Review and merge follow submission. Older records
keep `## Done when`. Atelier reads either heading, and a heading-only
rename preserves approval.

Rules:

- Only missions and items have IDs. A review is named by its round and a
  short random suffix, so two reviewers working blind on the same round never
  write the same file. A finding is named for its review and its number, as
  in `2-m2bn.1`, so two blind reviews never share a finding name either.
- An item's branch is named for its ID, and a mission's for its. No field
  records either.
- Membership is stored once, as `mission:` on the item.
- A mission's plan changes only at the human's direction, and a change to it
  needs one independent verdict on the amendment and answers to its fix-now
  findings. The other documents in a mission's directory are the agents', and
  they may change
  them during the run inside the limits Authority sets; a change to one of
  them is a change to the plan, except to `notes.md`, `architecture.md` and
  `decisions.md`. The Result, Plan responses, the lead, the living documents
  and the status
  are records, not plan.
- When a mission was created is read from the commit that created it, which
  `log` already reads. The record also stores `created_at`.
- A small mission may put a short Design section in `mission.md` and have no
  other document.
- Where a mission builds something whose goal is not clear until it is seen,
  it is derisked by a spike: a rough build of the whole thing, made with
  the human before the plan is written, on a `spike/<slug>` branch that never
  merges. Derisking says what the spike showed and whether the items rework
  its code or write fresh with it as reference. Its code reaches the base
  only through those items and their reviews. Any other mission's Derisking
  names its riskiest assumption and how that is settled.
- A question for the human is an item labelled `needs-human`. They answer, and an
  agent closes it with the answer.

### Where records change

Every change reaches the base one way, `atelier merge` of a branch, and no
record is committed on the base.

- A new mission, its documents and the items it starts with are written on
  the mission's branch, with its plan reviews, and reach the base when the
  plan merges.
- Any thread on a started item's branch, a non-dropped mission's branch or a
  backlog branch can file an item, set its fields, drop it, close an open
  item with a result, or settle a done item's deferred finding. Commit
  the records together and they reach the base with that branch's merge.
- `set` edits the checkout copy. On a started item's own branch this keeps
  its in-progress work. From another branch, edit its open base copy.
  `show` and `list` read the owner branch until it picks up the change.
  An item created by `start --new` exists only on its own branch until
  it lands. Change proposed mission membership on the plan's branch.
- Mission-level updates, a lead's notes and amendments of an agreed plan
  belong on a backlog branch. Dropping a proposed plan happens on its own
  branch. An amendment merges once its review and answers are committed.
- The commands that write these only write files. The agent commits them
  and pushes the branch with Git, and `submit` refuses while a record the
  branch changes is not committed.
- Two branches that change one record conflict when the second merges, and
  `atelier check` on the merged tree catches two that are each valid and
  contradict each other.

## Review

- **One file per review.** The reviewer writes it in the implementer's
  checkout, which is where T3 starts a delegated child by default.
- **What the reviewer is given.** The brief `review <id>` prints: the item's
  definition, the diff, the Report with its validation, earlier rounds' open
  findings with the author's responses, and the branch's
  pull request where a forge is configured, where CI's result can be read.
  It carries no author reasoning beyond the Report. It says the one thing
  the reviewer may write there beside its review: a new item, for a problem
  outside the item under review. A plan's brief says to publish the verdict
  first and then file such a problem on a backlog branch. From round 2 on it puts
  first what changed since the last round. Where the base was merged in
  between, that diff names only the paths the branch changes. Where the last
  round's commit is no longer in the branch's history, there is no such
  diff, and the reviewer is asked to review the whole change. Where the
  project declares components, the brief also gives the standards of each one
  the change touches ([What a reviewer is told](#what-a-reviewer-is-told)).
- **Three rounds, then the lead.** When round 3 or later asks for changes,
  the implementer takes it to the mission's lead, or with no mission to the
  thread that started it, before submitting again. The lead merges with
  `ATELIER_SKIP="<ruling>"`, adjusts its Scope or Ready for review, drops it, or
  rules to fix it, and then `submit` opens the next round. `status` says so;
  `submit` does not enforce it.
- **Recommendations.** Fix now, defer, or no action.
- **A fix-now finding blocks the merge, and has three exits.** The
  implementer fixes it. Where it is wrong, the implementer rebuts it with a
  fact or a test in the Report's Responses, and the next reviewer, who must
  be a fresh one, judges the rebuttal: it withdraws the finding, keeps it,
  or, when the finding is right but not for this item, keeps it at defer or
  no action with a line that says why. A rebuttal gets one try. Where it is
  real and not worth building, the implementer answers it `not built:
  <reason>`, which takes it straight to the mission's lead: the lead's
  `status` shows it, the next reviewer leaves it alone, and `merge` holds
  the item until the lead rules. With no mission, the thread that started
  the implementer rules. A finding at defer or no action blocks nothing,
  and the implementer may leave it with a basic reason.
- **Conditional approval.** Where every open fix-now finding has one
  outcome the reviewer would accept without reading it, shown by the diff
  or by a check `merge` runs, an item's reviewer may run `verdict
  conditional`. The item is approved, and each such finding is a condition.
  The implementer fixes each in a commit after the verdict commit, answers it
  `fixed in <commit>`, and runs `merge`, which checks the cited commits and
  CI on the head, with no second round. A condition rebutted goes back to
  `submit` and a fresh reviewer; one answered `not built` waits on the lead.
  The item brief says when to choose it: a `Critical:` finding, or one whose
  fix edits the Goal, Ready for review or Scope, takes `changes`. Once the item
  merges, `show` lists a condition as fixed in its commit and not
  re-reviewed, apart from fixes a later round confirmed. A plan review
  cannot approve on conditions.
- **The implementer does not ignore a fix-now finding.** A reviewer settles
  one without a fix, by withdrawing it or lowering it, and so does the
  mission's lead, who rules on a kept finding or one not built, either way,
  and records the ruling. The implementer passes no rule on its own work.
- **A question is advice.** An implementer that cannot settle something asks
  the thread that started it, or an advisor, as a working model asks a
  stronger one at a decision point and carries on. Nothing records the
  question or waits on it; the Report says what the answer changed. Anything
  that touches product direction goes to the human as a `needs-human` item.
- **A disagreement is found, not enforced.** The records already hold one: a
  `rebutted` Response with the next round's judgment of it, and a plan-review
  round whose reviewers differ. `list --disputed` prints them, `show
  <mission>` and the lead's `status` give a lead its mission's, and the
  gardener reads them first. Nothing blocks on them. A lead settles one either
  way: it merges past the finding with its ruling as the skip's reason, has
  the implementer fix it, or moves the disputed work out of the item's
  Scope into an item of its own.
- **The guidance applies three of these rules:** a rebuttal's one try, the
  fresh reviewer for a rebuttal and the 3-round cap. The tool refuses none;
  `status` shows the round, the one-try rule and the cap.
- **Deferred findings stay in their review file.** Merge creates no
  follow-up records. `list --deferred` shows the ones not yet settled, across
  done items, and the gardener settles each: `new --from` takes it into an
  item, and `drop` drops it with a reason. Either is written into the
  finding, with the thread that did it, so the list shrinks. A finding
  already settled cannot be settled again.
- **Plan reviews.** Start two blind round-1 reviewers at the submitted
  snapshot, from different labs where available. If one verdict has
  landed, the second reviewer still starts from the original snapshot.
  Each commits and pushes its review to the proposal branch. Both
  `approve` and `changes` count when the reviewers are distinct and
  independent of the planners. The planner answers every round-1 fix-now
  finding with `atelier respond` and commits the answers. The merge output
  and commit record the verdicts, the number fixed, and each decline with
  its reason.
- **A later plan round is advisory.** Plan edits and split verdicts do
  not invalidate round 1. The planner may submit for another look. The
  brief carries the answers and the plan diff since the last round when
  it has a common reviewed commit. An unfinished or dissenting later
  review leaves eligibility intact. A later review cannot fill a missing
  round-1 slot.
- **Amending an agreed plan.** One non-planner reviews the amendment on
  its backlog branch. The planner answers the review's fix-now findings.
  A new mission in the same change still needs its two round-1 verdicts.
  A recorded `ATELIER_SKIP` ruling can pass the review gate. Removing
  `mission.md` is refused.

## Proof and validation

- **Checks.** A project lists its merge checks in `atelier.ts`, and each
  component it declares lists its own ([Components](#components)). At
  home that includes CI on the pull request. At work it is local commands. `merge` runs
  or reads them. Nobody records a receipt.
- **Manual validation.** The Report's Validation section says what was driven
  and what was observed, with artifacts beside the item. A validation claim
  with no artifact is a finding. Each project's verify skill says what to
  capture.
- **Evidence records do not exist.**

## Merge

`merge` merges the branch its checkout is on, of any of the three kinds,
once the branch has what its contents need (see [Branches](#branches)). A
mission or backlog branch needs a passing merged-tree `atelier check` and
the review evidence for each plan change, and a mission dropped on its branch
is refused. On an
item's branch, `merge` runs only on an approved item (by its implementer, or
by its mission's lead without taking it over or using `ATELIER_SKIP`). The
Rust tool also merged a building item with `--trivial`, which the Bun build
refuses.
It checks:

1. A review of the latest round approves the item, with `approve` or
   `conditional`, and the approved requirements still hold: the item's Goal,
   Ready for review checklist and Scope match the reviewed commit, and every
   box is ticked. This holds in the merged tree too. Code edits and merges of the base since then need no new
   review; CI and the checks below judge the head. Each condition of a
   conditional approval has one answer `fixed in <hash>`, naming a commit on
   the branch after the commit that recorded the verdict. A changed
   requirement or a rebutted condition sends the item back to `submit`.
   Anything uncommitted in tracked files or in a newly filed item's record
   holds the merge until it is committed.
2. The merge checks the change selects pass on the merged tree ([Which
   checks a merge runs](#which-checks-a-merge-runs)). Where the forge names
   a CI workflow, CI passed on the head, or on an earlier commit of the
   branch from which the head differs only under `.atelier/items/` and
   `.atelier/missions/`, including a newly filed item's record. A change
   anywhere else, including `atelier.ts`, requires fresh CI.
   Eligibility is checked again under the merge lock. The
   latest finished run among those decides, except that when it failed and
   a newer one is still running, the newer one is waited for.

3. The item, and its mission, are not dropped, as read from the base and
   from the item's branch.

With a forge, the forge makes the merge commit: once its checks pass,
`merge` asks the forge to merge the pull request at the head it checked, as
a merge commit, and never pushes the base. Where the forge will not merge
yet, because a review or a check its branch protection requires is missing,
`merge` stops with "not yet" (exit status 3) and says which; it does not
wait for a person, and run again later it merges. Without a forge, `merge`
makes the merge commit and moves the base locally.

With a forge, `submit` has already pushed the branch and opened its pull
request, so CI ran during the review. `merge` pushes the branch whenever the
forge's copy is not the head, since the forge merges exactly the head of the
pull request and that must hold the approving verdict the reviewer committed
in the implementer's checkout. That push starts a CI run on the new head;
`merge`'s own check still counts a run on an earlier commit from which the
head differs only under the item and mission record directories, but a base
whose protection
requires CI on the head makes the forge wait for the new run, and `merge`
then stops with "not yet" until it passes. It opens the pull request if
there is none. Record-only mission and backlog merges skip the workflow
wait and still validate the merged tree with local `atelier check`. The
command may still return exit 3 for required checks. For an item,
Atelier waits for CI, for up to 9 minutes: it merges as soon as a run that
counts
passes, and refuses as soon as one fails with no newer run still going. The
wait holds no lock and writes nothing, so it can be interrupted. At the bound it stops with "not yet", not
a refusal, and the same command run again picks up. `merge` does the waiting
because the thread that runs it is almost always a delegated child, which
the harness neither lets watch a pull request nor wakes reliably. A forge
with no CI workflow still gets the branch pushed and a pull request opened,
and `merge` waits for nothing.

A merge that runs the checks says, before the line that reports the merge,
how many merge checks ran on the merged tree and that they passed, or that
none is named. Where the base's policy scopes its checks
([Components](#components)), it also names the checks it skipped and why,
and each base component whose checks did not run because the merged tree
no longer declares a component of its name. A
failing check refuses the merge, naming the check and how it failed, and
`ATELIER_SKIP` passes it only when its reason names the check's identity
(for an unnamed root check, its command) followed by a colon and a space,
as in
`ATELIER_SKIP="npm test: <why it may fail>"`: a reason given for another
rule never carries a merge past a failed check ([Check identities and
`ATELIER_SKIP`](#check-identities-and-atelier_skip)). One passed that way gets
its skip line instead, nothing says the checks passed, the last line says
which check failed and that the merge went ahead, and the merge commit
lists it under the checks that failed, not those that passed. A run that finds the branch already merged
says so, and says nothing of checks.

Once the base this clone has fetched holds the merged commit, `merge`
deletes the branch. On the forge's remote it does so only while the branch
is still at that commit, so a later push is kept, and a refusal is a
warning. Here it leaves the checkout detached at that commit; where a skip
left changes uncommitted, the branch stays checked out, and `merge` says so.
When the fetch after the merge fails it deletes neither, and `merge` run
again after a fetch does.

An item that is approved and not merged shows that way, with since when, in
`status` and `show`, so a wait that was lost is visible. The
time is that of the commit that recorded the approving verdict. It comes
from the records; nothing looks up CI to show it. An item approved on
conditions shows `approved, N fixes to make` until each is fixed.

A base that moved on needs no catch-up unless the merge conflicts or a check
fails on the merged tree. Catching up is `git merge` of the base, and the
approval stands. What changed on the branch since the approval, leaving out
what a clean merge of the base brought and the item's own records, is
listed by `merge` and `show`, so it can be looked at after
the merge; it holds nothing.

## Hooks and the bypass

`atelier setup` installs three Git hooks in a clone. Each runs `atelier
check` and says what it found in the output of the Git command it guards.

| Hook | Guards | Rule |
| --- | --- | --- |
| pre-commit | `git commit` | Every staged record is valid, the `atelier.ts` the commit would hold loads and is valid, a changed status is one the lifecycle allows from the status before, no commit on the base changes a record, and the declared documents the commit changes hold ([Checked documents](#checked-documents)) |
| pre-push | `git push` of the base | The base receives only merges. With a forge, every push that moves the base is refused, since the forge makes its merges. Without one, each new commit on the base's own line must be an Atelier merge; the commits a merge brought in are not looked at. |
| post-checkout | `git switch` | Nothing; it prints `status` for the branch just switched to |

When pre-push refuses commits made on the base, it prints one command line
that makes a branch holding them and puts the base back to the remote's
commit, keeping uncommitted changes. Where those changes touch the same
files, Git refuses the move and loses nothing, and the hook says how to
save them and finish. Where a new branch would not hold the commits, as
when the base has diverged from the remote's, it prints no such command and
says what to do instead.

Every rule a hook or a command applies can be skipped on purpose:

```text
ATELIER_SKIP="the reviewer is down and the human said to merge" atelier merge
```

- The reason is required; an empty one is refused.
- The Bun build takes it from the mission's lead, from the thread holding work
  in no mission, or from the human, and records which thread gave it.
- The skip is printed. Where Atelier makes the commit, as `merge` does, the
  commit message gets a line naming the rule and the reason; where a command
  only writes files, the commit line it prints carries that line. A skip in a
  hook shows in the transcript, as the variable on the Git command.
- Every refusal names the proper way out first and the skip second.
- A record Atelier cannot parse cannot be skipped past. That is not a rule;
  the tool has nothing to read.
- A malformed line under `### Responses` leaves the record readable.
  `check`, `submit` and `verdict` refuse it as a rule, which can be skipped.
  `merge` cannot skip it: what merges must be valid, and the line may have
  meant `not built`.

Git's own `--no-verify` still exists. It skips every hook, a project's own
included, and leaves no trace, so agents are told to use `ATELIER_SKIP`.
`status` says when a clone has no hooks installed.

## Configuration

`atelier.ts`, at the repository's root, holds the project's policy: its slug,
its base branch, an optional branch prefix, the forge, the root merge checks,
the [components](#components), which bundled guidance it uses, and its own
handlers for reviews.

```ts
import { defineProject } from "atelier"

export default defineProject({
  slug: "demo",
  base: "main",
  branchPrefix: "x/", // optional
  forge: { provider: "github", remote: "origin", ciWorkflow: "ci.yml" }, // optional
  checks: [{ name: "tests", run: "pnpm test", cwd: "web", paths: ["web/**"] }], // only `run` is needed
  guidance: { workflow: "default", replace: ["role/lead"] }, // optional
  links: ["api"], // optional: other repositories its declared documents link to
  handlers: { validate: (t) => (t.review.includes("Transcript:") ? {} : { problems: ["Show a transcript."] }) }, // optional
})
```

`guidance` selects the bundled workflow, `default` or `latest`, and names the
bundled roles and standards that the project's Markdown under
`.atelier/guidance/` replaces. That Markdown is content and stays there.
`handlers` holds any of `review` and `plan`, which add lines to the brief a
reviewer reads, and `validate`, which can refuse a verdict: an item whose
approval it finds a problem with does not merge, and a validator that throws,
hangs or answers in another shape refuses too, so one that cannot run never
passes. A handler may be written here or imported from a file of the repository
([how they run, with an example](../ts/README.md#guidance-and-handlers)).

It is code, so three rules decide when it runs.

- **The base's copy decides.** Every command, both Git hooks, `merge` and
  `atelier-server` read it at the base's tip. A branch's own copy is read
  only to learn which components it adds, moves, renames or deletes and
  whether it would load once merged, so a branch cannot weaken the root
  checks, or those of a component it leaves where it was. Its guidance
  settings do not apply to it and none of its handlers is called: the base's
  brief and validate its review. A change to
  `atelier.ts`, or to a file it imports, counts as code: it is reviewed,
  needs fresh CI, and runs every merge check. It imports nothing
  under `.atelier/`, whose files merge without a code review: the file is
  refused if it does.
- **Git names the base, before anything runs.** The base is the default
  branch of the forge's remote, `origin` unless the clone's Git setting
  `atelier.forge` names another. Where that remote names none, it is the
  clone's setting `atelier.base`, which `atelier trust` records from the
  branch checked out. A file that then declares another base, or a forge on
  another remote, is refused.
- **A clone runs it only once it is trusted.** `atelier trust` says so in the
  clone's own Git config, and runs nothing itself; `atelier trust --revoke`
  takes it back. In a clone that has not, every command that needs the
  project refuses in one line that names `atelier trust`, and `atelier guide`
  prints the bundled guidance and says the project's own was not read. CI
  trusts one process with `ATELIER_TRUST_EXTENSIONS=1`.
- **Trusting a clone trusts its branches' policy files too.** Where a
  branch's `atelier.ts`, or a file it imports, differs from the base's by a
  byte, the commands that ask what the branch declares run its copy: `status` for
  the local branch of each item you hold, `affected`, `review`, `check`, the pre-commit hook and
  `merge`. It runs in a process of its own for the time limit's sake, with
  everything you may do on that machine: nothing confines it. So trust a
  clone only where you would run the code of whoever pushes branches to it.
  Where the files are the same, the base's answer stands and the branch's
  copy is not run.

It may import `atelier`, `@atelier/workflows`, `effect`, Node's and Bun's
built-in modules, and files of the same commit by relative path, but no
package and none of the records. It has 10 seconds to load. One that throws,
hangs, fails as its process exits, imports anything else or exports another shape is a refusal that names
the file and the commit or the branch, never a project with no checks.

A change whose own `atelier.ts` does not load or is not valid is stopped
before it can lock everyone out: the pre-commit hook refuses the commit and
`merge` refuses the branch, and `ATELIER_SKIP` passes neither. A change that
takes the file away is refused the same way. `merge` also refuses a branch
whose `atelier.ts` names another base branch, or another forge remote, than
Git does, since every command in every clone would then refuse. That one is a
rule: a deliberate rename passes with an `ATELIER_SKIP` reason, and the
refusal gives the Git command each clone then needs. Where the base's copy is
the broken one, `ATELIER_SKIP` passes the hook so that the file can be
mended. The commit that brings a repository's first `atelier.ts` needs no
reason. In a clone that is not trusted yet the hook does not run that file,
and says so.

There is no second policy file. An `atelier` built before `atelier.ts` held
the policy read `.atelier/config.toml`, `.atelier/workflow.toml` and an
`atelier-component.toml` in each component's directory. This one reads none of
them, and a repository that still has them [is converted
once](upgrade.md#one-atelierts-in-place-of-the-toml-files).

Ordinary records have no per-project lifecycle. A project's own record kinds
are the `workflows` that `atelier eval` serves (`ts/examples/README.md`). A
named option is added when a second real project needs one.

## Components

A repository with several parts can give each part its own merge checks and
its own review standards, declared in `atelier.ts`. A change then runs
only the checks of the parts it touches, and its reviewer is told what each
touched part asks of a review: a threat model to apply to a public API, or
that a prototype needs no hardening. Nothing else changes: items, missions,
the review rules and the gates stay as they are, and a component adds no
gate of its own.

### Declaring one

A component is a value in the `components` of `atelier.ts`, written there or
imported from a file beside its code:

```ts
// web/component.ts
import { component, design, threatModel } from "atelier"

export default component({
  name: "web", // unique in the repository; a slug
  dir: "web", // from the repository's root
  description: "The shop's web app", // this and all below are optional
  lifecycle: "production", // or "experimental" or "deprecated"
  watch: ["pnpm-lock.yaml", "api/types/**", "!web/fixtures/**"], // paths that also count, or with ! do not
  setup: ["pnpm install --frozen-lockfile"], // run once before its checks
  checks: [
    // As a root check, with `cwd` from the component's directory, the default.
    { name: "tests", run: "pnpm test", paths: ["web/src/**"] },
  ],
  review: {
    guidance: "One person uses it: weigh broken flows over hardening.",
    docs: ["REVIEW.md", "../docs/shop.md"], // from its directory, inside the repository
  },
  userFacing: { run: "the usability check" }, // people use it: what to run before such work lands
  docs: [design("DESIGN.md"), threatModel("THREATS.md")], // from its directory
})
```

```ts
// atelier.ts
import { defineProject } from "atelier"
import web from "./web/component"

export default defineProject({ slug: "shop", base: "main", components: [web] })
```

A component covers its directory and every path a `watch` glob matches,
less any path a glob starting with `!` matches. Globs name paths from the
repository's root and take `*`, `**` and `?`. One that starts with `./` or
`/`, or ends in `/`, is refused, since Git never names a changed file that
way. Components may nest and overlap. A component's directory is one the
tree holds, below the repository's root and not under `.atelier/`. Moving it
takes the `git mv` and the edit of `dir` in one commit. Prose goes in
ordinary Markdown files that `review.docs` names, such as a rubric.

The documents `docs` and `review.docs` name are held to [a few
rules](#checked-documents), the review brief [names each
one](#what-a-reviewer-is-told), and `atelier docs` reports on them. What
`userFacing` does is [below](#components-people-use).

A root check in `atelier.ts` may take the same `name`, a `cwd` from the
repository's root, and `paths`. One without `paths` runs on every merge that
runs checks. Declaring a component is all it takes: there is no setting that
turns components on.

### Which checks a merge runs

`merge` compares the base's tip with the merged tree, `git diff
--no-renames`, so a moved file counts at both its old path and its new one.
A diff that fails refuses the merge; it never runs nothing in its place.
It selects:

- each root check with no `paths`, or whose `paths` a changed path matches,
  in the order listed;
- each component a changed path touches, by name, and of its checks each one
  with no `paths`, or whose `paths` match a changed path that is in the
  component. `paths` only narrows: a path it
  matches outside the component does not count, so add that path to
  `watch`;
- every check, root and component, when `atelier.ts` or a file it imports,
  on the base or in the merged tree, changed.

The base's tip decides which checks a component runs, as it does for
`atelier.ts`, except where the branch moves, renames or deletes the
component:

- **Edited in place.** A component the merged tree still declares under the
  same name, in the same directory, runs the base's checks, whatever the
  branch did to its declaration, so an edit cannot loosen its checks.
- **Moved, keeping its name.** A component the branch declares in another
  directory runs the checks the branch declares, from the new directory.
  Nothing reports it as not run, since a component of that name still runs.
- **Deleted, or renamed.** Where no component in the merged tree has a base
  component's name, that component's checks do not run, and `status`,
  `merge` and the merge commit say so by name. A component renamed in place
  runs the branch's checks under its new name.

A component the branch adds runs its own checks. So moving, renaming or
deleting a component is how a branch can change or drop that component's
checks for its own merge. The review brief lists the edit for the reviewer.

When no check is selected, `merge` makes no checkout of the merged tree and
says `0 merge checks ran (N skipped: no matching files changed)`. Otherwise it
checks the merged tree out once and runs the root checks in their `cwd`,
then, for each component by name, its `setup` commands in its directory and
its checks in their `cwd`. A `setup` that fails stops that component's checks
and fails as `<component>:setup`. A `cwd` missing from the merged tree, or
one that leads out of it through a symbolic link, fails that check by name.
Every merge, one of records alone included, also validates what the merged
tree declares, so two branches that each add a component named `ui` cannot
both land.

Each check ends in one of four ways: it passed; it was skipped, since no
file it watches changed; it failed and `ATELIER_SKIP` passed it; or it did
not run, since its component's `setup` failed. `merge` prints them, and
writes them into the merge commit's message, from one list, so a skipped
check is never reported as passed. `status` on an approved item forecasts
the same selection.

### Check identities and `ATELIER_SKIP`

Each check has one identity, which every message and skip uses: a root
check's `name`, or its `run` when it has none; a component check's
`<component>:<name>`, or `<component>:<run>`; and `<component>:setup` for a
component's setup. Two identities that read the same once their whitespace is
made one line are refused before any check runs, except two unnamed root
checks with the same `run`, which configs written before `name` existed may
hold.

A failed check passes only when the `ATELIER_SKIP` reason names its
identity, followed by a colon and then a space or the reason's end:
`ATELIER_SKIP='web:tests: flaky on this host' atelier merge`. The reason is
read once, from left to right. An identity counts only where it starts the
reason or follows a space, a quote or a backtick; where more than one is
written there, the longest counts, and reading goes on after its colon.
Nothing else names a check. So:

- `web:printf x; false: flaky` names `web:printf x; false`, not a root
  check `false`;
- `make web: flaky` names `make web`, not `web`;
- `false tail: flaky: expected` names `false tail`, not `tail: flaky`;
- `failed: flaky; api:setup: registry down` names both `failed` and
  `api:setup`;
- `true:flaky`, with no space after the colon, names nothing, where 0.10.0
  took it to name `true`.

The hint a refusal prints, `<identity>: <why it may fail>`, always names the
one check it is for.

### What a reviewer is told

Where the project declares components, `atelier review` gives each
one the change touches since it forked from the base a place in a
Component standards section before the diff: its directory, its lifecycle,
its guidance, and a `git show <revision>:<path>` line for each document it
declares, in `review.docs` or in `docs`. One in `docs` has its kind in front,
`design:` or `threat model:`, and one in both is named once. The section
asks the reviewer to weigh them as it sizes the change's risk, toward more
scrutiny or less, and says they add no rule the verdict must pass. `experimental` adds that a reviewer judges whether it
works and leaves hardening, polish and scale out unless the guidance asks
for them or the work would come out wrong without them; `deprecated`, that
a change should keep what depends on it working. A component with no
lifecycle shows none.

Whose standards those are:

- **A component is its name.** Where the base's tip has a component of that
  name, the base's copy holds, read in the base's directory, whatever the
  branch did to its own copy: kept, edited, moved, or left behind by a base
  that moved it. Only a name the base lacks is the branch's, read at the
  commit under review. A component renamed in place shows its old name with
  the base's standards and its new one as added. This differs from merge
  checks on a move: a moved component keeps the base's standards but runs
  the branch's checks from its new directory ([Which checks a merge
  runs](#which-checks-a-merge-runs)).
- **Edits to the policy are part of the change.** A branch that changes
  `atelier.ts`, a file it imports, or a document a component declares, in
  `review.docs` or in `docs`, gets a line that lists them, says the standards
  shown for components the base already has are still the base's, and asks the
  reviewer to review the edits, since they change how later work is reviewed
  and checked.
- **A declaration that does not validate stops no review.** Where the
  branch's `atelier.ts` does not load or is not valid, the brief says so and
  gives the standards of the base's components the changed paths touch.

### Components people use

`userFacing: { run: "<what to run>" }` marks a component whose work people
see, and says what to run before a change to it lands. `run` is a sentence or
one command: it is shown on one line, with any line break in it made a space.
When an item's change
touches one, its implementer's `status` says so from the first commit until
the merge, and so does the review brief, under that component's standards:

```text
web is user-facing. The Report says what its usability run found, or `usability: not applicable`. Before a change to it lands, run: the usability check
```

It adds no gate. `gate` and `merge` decide as they would without it, since a
flag can neither run a usability check nor tell a real run from a claimed
one. A Report says `usability: not applicable` where the change alters
nothing anyone sees, as many builds, tests and refactors do.

- **What touches it** is what gives a reviewer its standards: a path in its
  directory, one its `watch` matches, or an edit of its declaration. A change
  that reaches it only through its `watch` therefore gets the line. A watched
  stylesheet or shared type can change a screen as surely as a file in the
  directory, and a line that need not have been there costs three words in the
  Report. A path that never matters is excluded with `!`.
- **Whose declaration counts** is as for standards. For a name the base has,
  it is the base's, so a branch that takes the flag away, rewords it, or moves
  or deletes the component still gets the base's line, and one that adds the
  flag to such a component gets none yet. For a name only the branch has, a
  renamed component's new one included, it is the branch's.
- **What cannot be told is said.** Where the branch's `atelier.ts` or the
  base's is not valid, `status` says so in place of the line. It says so too
  where this clone has only the remote's copy of the branch and the base
  declares a `userFacing` component; where the base declares none, a
  component such a branch adds is seen once the branch is fetched, and by
  the brief meanwhile. `status` reads what is committed.

`atelier docs` then lists [the merged items whose Report has no word on
usability](#merged-items-with-no-word-on-usability).

### Seeing what a change touches

- **`atelier affected`** forecasts this branch as `merge` would merge it now,
  the same answer `status` gives, one fact a line: `Changed paths:`,
  `Components:`, a `Runs:` or `Skips:` line for each check by identity, a
  `Not run:` line for each base component whose name no component of the
  merged tree has, and
  `Merge checks:` with the counts. `atelier affected <base> [<head>]`
  compares two revisions directly, by `<base>`'s `atelier.ts` and components and
  those `<head>` adds, which is what a CI job choosing its work would call.
  A backlog or mission branch has nothing to forecast.
- **`atelier patterns`** counts merged items and review rounds by component,
  as the base's tip declares them. `show` and `log` say nothing of
  components.

### Checked documents

`atelier check`, the pre-commit hook and `merge` hold a repository to the
documents its components declare, in `docs` or in `review.docs`. A repository
that declares none is asked for none, and nothing is read for it. The purpose
is a boundary that is written down: a reviewer who can read what a part
defends, and what it chose not to, finds real holes and leaves the rest
alone. Each problem is given with its file and line:

- a declared document that is not a file, at the line of `atelier.ts` or of a
  file it imports that declares it, where that line quotes the path. A
  symbolic link counts as no file: declare what it leads to;
- a heading the document must have and lacks, at its first line;
- a relative link or image that leads to nothing in the tree, that ends in
  `/` and leads to a file, or whose `#heading` is none of the target's;
- an `atelier://` link that is no address `atelier open` takes, or that names
  a repository `links` does not list: `links: ["api"]` in `atelier.ts`.

**Headings.** Only a document in `docs` has any it must have:

| Kind | Must have | Why |
| --- | --- | --- |
| `threatModel` | `What stands in the way`, `Decisions`, `Not defended` | A reviewer weighs a finding against the defences there are, does not reopen what was decided, and asks for no hardening of what was left undefended on purpose. Open with what is protected and from whom |
| `design` | `Decisions` | What was chosen and why is what a later change must not undo unknowingly. The design documents that have served here share no other heading |

`threatModel("THREATS.md", { headings: ["Boundary"] })` asks for its own list
in place of the kind's, and an empty list asks for none. The kinds' lists are
`REQUIRED_HEADINGS` in `ts/packages/delivery/src/documents.ts`. A heading
matches at any level, and by what a link's `#heading` would call it, so
letter case and punctuation do not count: `### Not defended:` is one. What is
under it is for a reader to judge.

**Links.** The document is read as CommonMark, so a link in a code span, a
code block or raw HTML is not checked. A heading, one a kind requires or one a
`#heading` names, is any CommonMark reads, in a quote or a list item too, by
its plain text: `# _Decisions_`, `# [Decisions](log.md)` and `Decisions`
underlined with `---` (Setext) are each `Decisions`. Front matter is not
read: the block from a first line `---` to the next line that is `---` or
`...`, where it is a YAML mapping. Any other block there, one that is not
valid YAML included, is read as Markdown. A URL, a path that starts with `/`, and
the fragment of a file that is not Markdown or of a link with a `?` are left
alone, and so is a path inside a submodule or past a symbolic link, which the
tree does not hold. A document in `review.docs` that is not Markdown is only
asked to be there. Whether a target in another repository exists is for
`atelier docs --links`: this reads no other checkout and no network.

A `#heading` that a forge's page finds is accepted: `#a--b` for `## A & B`,
`#setup` and `#setup-1` for the first and second of two `## Setup`, and `#top`.
A run of hyphens or spaces counts as one, and none counts at either end, so
`#a-b` passes for `## A & B` too: the check is for a link to a heading that is
gone, not for a forge's exact spelling. An anchor written in HTML
(`<a id="x">`) works on such a page and is refused all the same, since raw HTML
is not read. `atelier open` has a stricter reader of its own. It finds only a
line that starts with `#`, takes its markup as part of its text, and opens no
heading that appears twice or by its number, so an `atelier://` link may need
another spelling.

**What the hook leaves to `check` and `merge`.** The hook reads only the
declared documents the commit changes, and every one when the commit changes
`atelier.ts` or a file it imports, so another commit costs no reading and is
not refused for a problem already there. It therefore accepts a commit that
deletes or renames what an unchanged document links to. `atelier check` and
`merge` read every declared document and refuse that.

**Which tree, and whose declaration.** A document is judged by what the same
tree declares, and a link by what that tree holds: the index for the hook and
`--staged`, the merged tree for `merge`, a commit for `--at`. For the
checkout it is the files Git tracks, as they stand, so a link to a file you
have written and not added fails, as it would for everyone else. A branch
that adds a declaration and its document is therefore held to it before it
merges, and one that takes both away is not. Loosening a declaration is an
edit of `atelier.ts`, which is code a reviewer sees and which runs every
check.

**What a reason passes.** `atelier check` reports every problem and reads no
`ATELIER_SKIP`. The hook and `merge` refuse under one rule, which a reason
passes like any other, so a broken link never leaves a repository unable to
merge the change that mends something else. A declaration that is not valid,
one whose path leaves the repository or leads to its root included, is
refused whatever the reason ([Validation](#validation)). No other command
stops on a document: with one missing on the base, `status`, `affected`, `review`, `guide` and the rest go
on, the review brief says it is missing, and `atelier docs` lists it.

### Documents that may have drifted

`atelier docs` helps a gardener choose which document to read first. It covers
every document a component declares, in `docs` or in `review.docs`, as the
checkout's `atelier.ts` declares them, so a branch can look at a declaration
before it merges. It exits 0 whatever it finds, a declared document that is
missing included, and no hook, `check` or `merge` calls it. Only a wrong
command, or an `atelier.ts` that does not load or is not valid, is an error.

**What changed since.** For each document it gives the number of changes to
the component's directory since the document last changed, and names the
newest three.

- It walks `HEAD`'s first-parent history, so a merge counts once, whatever
  number of commits its branch had. A merge that changed the document and the
  component counts as neither ahead of the other. On a branch, taking the base
  in is one change too, so the base gives the fuller count.
- A change to the component's documents alone does not count, nor does one the
  component's `watch` excludes with `!`. Changes that touch only paths the
  component watches are counted apart, since the component itself did not move.
- Any committed edit of the document starts the count again, a move or a fixed
  typo included. An uncommitted one does not.
- Each change is matched against the directory the component has now. When a
  component's directory moves, the move is listed, but changes made before it
  are not counted. Following a component across moves would mean evaluating
  `atelier.ts` at every commit.

**`verified_at`.** A document may say in its front matter when someone last
read it against the code:

```markdown
---
verified_at: 2026-12-31
---
```

It is a date in UTC, written `YYYY-MM-DD`. Where it is later than the
document's last change, the count starts from that date, and what landed on
the day itself still counts. A date in the future, or a value that is no such
date, is ignored, and the report says so. No change has to touch it.

**Paths that are gone.** It reads the document as CommonMark, and lists each
path in a code span, a relative link or an image that is not in the checkout,
with its lines and the change that deleted it: the merge, where a merge landed
the deletion. Front matter and code blocks are left out. A footnote's first
paragraph is read as prose, and its later, indented ones as the code blocks
CommonMark takes them for. A document may name such a path on purpose. It does
not list:

- a path under a heading that marks history, one that holds the word history,
  historical, changelog, removed, retired, dropped or superseded, or under a
  heading below that one;
- a shorthand that is the end or the middle of a path that exists, such as
  `src/main.ts` for a package's;
- a path Git ignores, such as a build's output, or one under `.atelier/` that
  the history never held;
- a code span with a space, a placeholder or a glob in it, or one the history
  never held whose first part names no directory there.

**Links to other repositories.** With `--links --sources <file>` it resolves
each `atelier://` link outside code as `atelier open` does, from the checkouts
that file grants, and lists each whose target is gone. A link whose key the
reader has not bound, or whose checkout cannot be read, is listed as not
checked. Nothing is fetched. Without the flag it says nothing of other
repositories.

### Merged items with no word on usability

Where a component is [`userFacing`](#components-people-use), `atelier docs`
ends with the merged items that changed one and whose `## Report` does not
hold the word `usability`, in any case. It gives how many there are and the
newest three, and `--json` gives them all. It is a queue for a gardener to
sample, not a count of defects. The test is crude on purpose: the tool does
not judge a Report, so one that only mentions the word is not listed, and an
item someone did try, but did not say so, is.

- An item is judged by the merge that landed it on `HEAD`'s first-parent
  history, its own or another Atelier branch's that carried it, and counts
  where that merge changed a path in the component or one it watches. An item
  closed with no merge does not count. On a branch, items that came in with a
  merge of the base do not count either, so the base gives the full queue.
- Each merge is matched against the components the checkout declares now. So
  marking a component brings in the items merged before it was marked, whose
  authors were never told. Items merged before a component's directory moved
  are left out, unless they changed a path it still has or watches.
- The Report is read as `HEAD` holds it. An item record that does not read is
  counted apart.
- A repository with no items, or with no `userFacing` component, prints
  nothing of this.

### Validation

`atelier check` validates what the checkout's `atelier.ts` declares, with
`--staged` what the index's does, and with `--at <rev>` a commit's; the
pre-commit hook validates the index's, whatever the commit stages; and `merge`
validates the merged tree's. A component has a slug `name` no other
component has, a directory the tree holds, no unknown field, valid check
names and unique identities, globs that compile and can match, a `cwd` and
documents inside the repository, and no empty command. Whether a document is
there is a rule of its own ([Checked documents](#checked-documents)).
`ATELIER_SKIP` passes none of this. A checkout, an index or a
revision that holds no `atelier.ts` fails `check`. The hook refuses that too,
except on a branch that forked before the base had one.

What an `atelier.ts` declares is kept in the running process alone, by the
text of the file and of all it imports, so one command runs a given text
once. Nothing is written to disk, and nothing a check builds is kept
between merges.

### Limits

- A changed path that is not UTF-8 is matched with each bad byte written
  `\xNN`, so a `?` over such a byte misses. The component's directory still
  matches.
- `status` does not list `setup` commands; a failing one names
  `<component>:setup`.

### What components do not do

- **No per-component review gate.** A component cannot require a second
  reviewer or forbid `merge --trivial` or `verdict conditional`: across 992
  items in six repositories `--trivial` was used twice and conditional
  approval caused no escape anyone traced, so a gate would add a
  multi-reviewer state machine for little.
- **No build cache.** Each merge's checkout starts cold. Keeping build output
  warm is the toolchain's job (`CARGO_TARGET_DIR`, `sccache`, a package
  manager's store), so a merge check should be one that is fast from cold,
  and the slow suites stay in CI.
- **No `components:` field on items or missions.** What a change touches
  comes from its diff.
- **No committed index of components.** It would conflict whenever two
  branches add one, and drift from what `atelier.ts` declares.
- **No JSON output.** Output is dense Markdown for every reader (ADR 0022,
  in the design record's Decisions). Nor is there a Backstage
  `catalog-info.yaml`: its envelope buys nothing in one repository.
- **`atelier-server` gives nothing on components** yet.

### This repository

Atelier declares three components in its `atelier.ts`: `atelier-ts` in `ts/`,
`atelier-server` inside it in `ts/packages/server/`, and
`agent-factory-evals` in `evals/agent-factory/`. Each has a design document,
and the server a [threat model](architecture/server-threat-model.md). None has
checks of its own, so they add review standards and no merge check.
`ts/packages/cli/test/dogfood.test.ts` compares them with every case of
`scripts/ci-jobs.test.sh`.

## Scorecard

Atelier is judged on these. Outcomes are the constraint, costs are what it
drives down, and exchange rates decide what to cut.

| Group | Measure | Before |
| --- | --- | --- |
| Outcome | Defects found after merge, traced to the item that caused them | 15 of 277 merged items in atelier (5.4 per 100), a floor; 18 of 361 in astromech; the other three filed almost no bugs |
| Outcome | The human's interventions per mission, by kind: status question, unsticking a stall, correcting direction | 0 to 17 per started mission, median 2.5; 39 of 60 correcting direction |
| Cost | Process share: an item's tool calls and tokens not spent reading, editing or testing product code | atelier 28.0% of shell commands and 21.6% of token cost; 7.6% to 20.3% of commands elsewhere |
| Cost | Confusion: refused or errored calls, help lookups, commands run by the wrong role | atelier 25.2 per 100 `atelier` calls, about half help lookups; 16.39 to 24.27 elsewhere; wrong role not measured |
| Cost | Tokens per merged item | Median $3.06 in atelier, $3.22 to $13.81 elsewhere, at list price, orchestrator threads left out |
| Exchange | Gate precision: refusals that stopped a real mistake | 11 of 100 |
| Exchange | Review yield: fix-now findings that are product defects | 46 of 100 (45 with one label corrected) |
| Exchange | Skips: how often each rule is passed with `ATELIER_SKIP` | No such mechanism |
| Codebase health | Tool calls before an agent's first edit on an item | Median 22 in atelier, 10 to 21 elsewhere |
| Codebase health | Rework: lines deleted within two weeks of being written | atelier 10.8%; 3.4% to 7.2% elsewhere |
| Codebase health | Where each defect was caught: the author's tests, CI, review, after merge | atelier: review about 191, CI 6, after merge 15; the author's tests not observable |
| Codebase health | Non-test lines of Rust | 48,989 |

The Before column is the November 2026 baseline. Each number's method,
coverage and limits are in
[scorecard-baseline-2026-11.md](architecture/quality/scorecard-baseline-2026-11.md).

The codebase health rows are trends for one repository against its own past.
Agents are not scored on them, and none is a limit.

The tool computes none of this. Its part is facts: `log` says
what happened to each item, `list` says how things stand, and the records hold the
findings and each bug's `caused-by`. Rework and line counts come from Git.
Tool calls, tokens and interventions come from T3's events and the
transcripts, by scripts on the host that has them. Whether a finding was a
product defect is a judgment. Which numbers to take, which threads to read
behind them, and what to make of both, is the gardener's procedure,
`procedure/garden`.

## Out of scope

- Atelier starting, stopping or steering agents.
- Live thread status. `atelier-server` joins it to the records, for T3 Code's
  Atelier frontend to show.
- Per-project lifecycles on v3 records (opt-in project workflows live
  separately in `atelier.ts` / `.atelier/work/` via `atelier eval`; engineering
  adoption is tracked separately in `atelier-n248`).
- A command that computes the scorecard, and a scorecard page.
- A view of what changed between the merge of a mission's plan and its
  result. It is a derived view for a client to build. The tool gives it the
  data: records readable at any commit, and, from `log`, every
  action with the commit it happened in.
- Coordinating clones beyond the claim. Two clones of one remote cannot
  both start one item, since `start` pushes the branch it makes, and each
  sees the other's work once it has fetched. Nothing else is coordinated
  across clones, and no command fetches more than the base and a lost
  claim's branch.
- An integration branch for a mission, a database or a lock service for
  records.
- Anything for a second user: onboarding docs, installers beyond what exists,
  other forges.
- Review gates per component, and caching what merge checks build (see
  [What components do not do](#what-components-do-not-do)).
