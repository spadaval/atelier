# The Desk: product intent

Status: accepted with mission atelier-z4cr (2026-11-11), and changed by
mission atelier-to83 (item atelier-v958, 2026-11-13), which took the go-ahead
away. The decisions it rests on are in [the design
record](../design.md#decisions).

## Why it exists

Atelier has two kinds of user. Agents do the work, and they use the `atelier`
command and its records. One human decides what is worth doing, keeps the
ground such that agents can do it, and judges the result. They have no tool of
their own. The old tool's site mirrored the tracker: it listed
records, and every problem with it came from that. The human does not need
to see records. They need to make a small number of decisions well.

The Desk is that tool. The tracker is where agents work, and the Desk is
where the human plans, tends and reads results.

## Who it is for

One person running fleets of agents across several repositories on one host,
at a desktop for planning and on a phone for checking in and answering.

## Its jobs

In order of importance:

1. **See and stop.** Nothing asks for their go-ahead: a mission starts from a
   conversation with them, its plan merges once two reviewers have given a
   verdict on it and its planner has answered each finding they asked to
   fix, and its items start after that. So the Desk shows them what is proposed and
   what is in motion and who is doing it, across every repository, tells them
   when a plan is proposed and when it merges, and lets them stop a mission
   with their reason. A mission's why, outcome, design and documents are on one
   page, with a planning session started from there.
2. **Tend.** Keep each repository easy to navigate, change and validate:
   numbers against the last period, the worst spots, and at most three
   proposals, each a root cause with its trips as evidence. The same for the
   backlog: what to do next and what not to do.
3. **Read results.** A finished mission's debrief, what was decided on their
   behalf, and what changed since they last looked.
4. **Answer.** The short queue of things only they can do: items labelled
   needs-human, and threads waiting on a person. A question an agent has
   goes to the thread that started it, not to them; where two models
   disagreed, the Desk shows it, and nothing waits on them for it.
5. **Watch.** Which agents are running, on what, and whether one is stuck.
   This supports the other four. The Desk is not a monitoring tool.

## Principles

- **Missions are the unit of attention.** Items show only inside the mission
  being planned or judged.
- **Decisions, not records.** A page is built around a decision the human
  has to make. A page that only lists records is a sign it is not finished.
- **Causes, not incidents.** A trip, a finding or a failed run is evidence.
  The Desk groups evidence under a claim and asks about the claim.
- **Sessions, not queues.** Planning, backlog passes, gardening and spikes
  are done with an agent in conversation. The Desk starts that session and shows
  its state. It does not leave a list to be answered later.
- **Everything decided becomes a record.** A stop is written by the
  tracker's own function, the one `atelier drop` calls, under the human's
  name, and is finished only once it is published. The Desk holds no
  decision the tracker does not.
- **Derived figures say where they come from.** A number estimated from git
  or from T3 is marked as one.
- **Agents never need it.** No agent reads the Desk, and no check or merge
  consults it.

## What it never does

- It is not a source of truth, and it gates nothing.
- It is not a record editor. It offers the few actions that are the human's.
- It is not a chat client. Conversations happen in T3 Code; the Desk starts
  and links to them.
- It does not score agents or people.

## Its pages

- **Repositories**: each repository with its missions, what is in progress,
  how many plans are proposed and how many items need them, and when its
  remote was last fetched.
- **A mission**: its sections, documents, items and plan reviews, read from
  its branch while it is proposed, with the branch, its pull request and the
  verdicts of its last round. Its state is proposed, agreed, stop not
  published yet, stopped, or done. Each item not started says that it can
  start now or what it cannot start until. A proposed plan has "Stop this
  plan"; an agreed mission shows the commands that stop it. Each change to
  its plan that has not merged, the proposal or an amendment on any branch,
  says whether it is ready to merge or what it waits for, as `atelier
  merge` judges it: two verdicts that count on a proposal's first round,
  one on an amendment, and the planner's answer to each fix-now finding of
  that round. Later rounds advise. A plan finding the planner answered is
  shown closed, as fixed in a commit or as declined with the reason, and
  not as open for good, whatever a later round says of it. One the
  planner still owes an answer stays open until it is answered by name: an
  answer to a later round's finding does not close it.
- **An item's reviews** show whether a reviewer approved it, approved it
  conditionally, or asked for changes. An approved item with open conditions
  says how many fixes remain and how many wait on the lead. After merge, each
  discharged finding names its fix commit. Findings confirmed by a later
  reviewer name that round. The approving review lists branch changes since
  approval, excluding clean base merges, and identifies any paths where the
  comparison conflicted. These changes are informational.
- **A mission's history** is served at
  `GET /api/repos/{repo}/missions/{id}/history` (M5), read from the records
  as `atelier log` reads it: when the plan was written, merged and amended,
  and each action on its items. No page draws it yet. The progress log and
  the week strip still read `/api/history`, which is estimated from commit
  subjects and stays so until `t3-extension/fixture-desk.mjs`, whose history
  is empty commits, is updated.
- **Proposed**: every proposed plan and every amendment of an agreed one,
  with its branch, pull request and last round's verdicts, and where it
  stands for its merge: how many verdicts count of those it needs, and how
  many of the round's findings are fixed, declined and unanswered. A plan
  change on an item's branch says it cannot merge from there. Every
  other branch that changes records is listed with what it adds, changes or
  drops. A plan dropped on its branch is not proposed.
- **In motion**: every started item, read from its branch, with the thread
  that holds it and whether T3 Code lists that thread as running; and every
  mission in progress with its lead.
- **Disputed**: what `atelier list --disputed` gives: each rebutted finding
  and what the next round made of it, each plan-review round whose
  reviewers disagreed, and each plan finding its planner declined, with the
  reason, including those on an amendment's branch that has not merged,
  with each side's model where the review or T3 Code names it.
- **Inbox**: proposed plans they may stop, threads waiting on a person,
  needs-human items, and the plans proposed and merged lately.
- **Agents**: T3 Code's live threads and what each holds.

The Desk can also be shown inside T3 Code, in its right panel, by an
extension that runs on their desktop app. There T3 supplies the frame: its
tab names the Desk, so the Desk draws no sidebar, brand or theme toggle of
its own, only the page, its breadcrumb and a link to the inbox, laid out for
a panel 400 to 750 pixels wide.

Inside T3 Code the Desk also gives three views made for it, which the human
settled on in a spike on 2026-11-16:

- **This thread**, in the right panel beside whichever thread they are
  reading. It shows what that thread holds, the missions it planned or
  leads with every item and the threads on each, the other threads it
  started, the records its conversation names, and what of all that waits
  on them. A thread that holds, started and names nothing shows its project
  at a glance instead. For a mission it holds, it says where each unmerged
  change to the plan stands: ready to merge, or how many more reviews and
  answers from its planner it waits for. It follows them from thread to
  thread. The T3
  extension draws it itself, in React with T3 Code's own components, from
  the Desk's reads and what T3 Code tells it of the thread. An item, the
  inbox or a proposed plan opened from it shows as that Desk page in the
  panel, with a way back, and stays there while they move between threads;
  an agreed or done mission opens the mission page. The Desk's own This
  thread page stays until the release that draws it natively is installed
  (atelier-yy4j).
- **The mission page**, over T3 Code's main area, for one agreed or done
  mission. The T3 extension draws it itself, in React with T3 Code's own
  components, from the Desk's reads; it replaces mission control, which the
  extension no longer opens. While the mission runs it answers whether it
  needs them and whether it is getting there: one sentence on how many
  items are being built, in review, approved with open conditions or merging;
  a line for each amendment of its plan that has not merged, saying whether
  it is ready to merge or what it waits for;
  *Needs you*, each item labelled needs-human and each thread waiting on a
  person or quiet for 30 minutes, with the button that deals with it; *At
  work*, each other live thread with its latest line; and the items not
  started, each saying it can start or what it waits on, the merged ones
  and the Outcome, each folded to a line. Once
  done it shows the Result as written, a lane per item over time from the
  plan's merge to the close, including time after a conditional verdict, and the merged items with the most review
  rounds first, each opening its pull request. It has no log of the
  mission's steps. A proposed plan's title opens its record page instead.
  The Desk's own mission control page stays until the release that draws
  the mission page natively is installed (atelier-yy4j).
- **The project home**, over T3 Code's main area, for one repository:
  what is under way now, what comes next and which plans are proposed for
  later, each mission folding open to its items and who holds them, and a
  strip of what started and merged each day this week. Open items in no
  mission are one list under what comes next, the most urgent first.
  The T3 extension draws it itself,
  in React with T3 Code's own components, from the Desk's reads. The
  project's name in a thread's breadcrumb or under the composer opens it,
  as does the row for a repository's other missions in the sidebar. A
  mission's title opens the mission page, or a proposed plan's its record
  page; an item opens its Desk page, with a way back. The Desk's own
  project home page stays until the release that draws it natively is
  installed (atelier-yy4j).

The inbox opened over the main area spreads into columns. T3 Code's own
sidebar and project strip read their missions, threads and what can start
from the Desk too, and draw them themselves. The mission page's lanes and
merge times, mission control's progress log and the week's strip are read
from commit subjects, so they can miss a step, and "waited on you" marks
only the items an old record says they readied and those labelled needs-human.

Every page that reads a repository says when the Desk last fetched its
remote. The Desk fetches each one on a timer its configuration sets, every
five minutes on this host, so work pushed from another clone shows within
that time.

## Stopping a mission

A stop drops the mission with their reason, as `atelier drop` does, and counts
once it is published (docs/design.md, Where each command writes):

- **A proposed plan**: the Desk stops it itself. It writes the drop in a
  clone of its own, commits it, pushes the plan's branch and closes its pull
  request. The plan is shown stopped once both are done; with the drop
  pushed and the pull request still open, the stop is shown as not
  published yet.
- **An agreed mission**: its stop reaches the base by a record-only branch.
  The Desk writes the drop on `backlog/drop-<id>` in its clone and pushes
  it (atelier-c63p), and landing that branch is delivery's. A stop someone
  has written is shown as not published yet, naming its branch, until that
  branch merges, and then as stopped. The page also gives the commands that
  stop it by hand.

## Giving the go-ahead

On the TypeScript service, a proposed plan's page says where the human's
go-ahead stands and what the plan still owes before it can merge, the
human's own decision first. They give the go-ahead there with their words,
for the plan as the page shows it: if the plan has changed since, it is
refused and they read it again. It is written into the plan under their
name, as `atelier authorize` writes it.

## Being told

They are told when a plan is proposed and when it merges, so the veto the
missing go-ahead leaves them is real (settled 2026-11-13 by the mission's
lead):

- The Desk notices both on its fetch timer, by comparing each repository's
  missions with what it saw last. It keeps what it has seen in its state
  directory, so a restart tells nothing twice, and the first look at a
  repository tells nothing.
- It runs the command its configuration names, with a title, a line of text
  and a link to the plan's page. On this host that is `notify-mail`, which
  mails them from their own Gmail account to itself through `gog`. Mail from
  their account on a timer is theirs to switch on, so the installed configuration
  leaves it off until they do; the inbox lists the news either way.
- T3 Code's Browser panel was turned down for this: it lags off the LAN. An
  agent that proposes a plan may also show its page in its own thread
  (atelier-plr9).

## Where the TypeScript service differs

The Desk is served by the TypeScript service, `ts/packages/desk`, built as
`atelier-desk` (atelier-dmqp). Its answers differ from the Rust service's
in these ways a client can see, each on purpose:

- **Times end in `Z`**, not `+00:00`. Both are RFC 3339 times in UTC, the
  core writes `Z` in every record, and the Desk app and the T3 extension
  read a time only through `Date`, which takes either.
- **An agreed mission's page offers the stop** (`can_stop` is true for it,
  as for a proposed plan, where the service can publish). The Desk writes
  the drop on a backlog branch, as above, where the Rust service could only
  give the commands. `stop_commands` still says how to stop it by hand.
- **A mission history's `action` is its commit subject's first word, and
  `passed_over` is empty.** The core reads history from commit subjects,
  as the `atelier log` command does, and skips a version that does not read
  without naming it, so nothing is listed as passed over. No client reads
  `GET /api/missions/{id}/history`; the pages read `GET /api/history`.
- **An item review's post-approval comparison is not made**
  (`changed_since` is null, with no `comparison_conflicts` or
  `comparison_error`), so an item's page does not list the branch changes
  since its approval. atelier-b5ms dropped the post-approval notice: `gate`
  and `merge` refuse an approval whose Goal, checklist or Scope changed.

An item's `ready` is read from its record, as the Rust service reads it.

## How it fits

| Source | What the Desk takes from it |
| --- | --- |
| Records, through the core | Missions, their documents, items, reviews and the history of actions |
| Git, through each repository's remote | Branches pushed from other clones, fetched on a timer |
| The forge, through `gh` | Each branch's pull request and its state; closing a stopped plan's |
| T3 Code, through its MCP server | Threads, their models and state; a way to start a session |
| A daily feed | Numbers, worst spots and candidate causes, read from history and transcripts by an unattended run |
| A host-wide SQLite database | Trends, findings, and what the human last saw. Nothing a record holds. |

The Desk writes no record itself. It calls the core's own functions for
the human's actions, the ones the `atelier` command calls, under their name, and
writes only in a clone of its own, never in a served repository's checkout. The tracker can be rebuilt without the Desk changing its
purpose, and no agent, check or merge depends on the Desk.

## What it is built from

A Bun service, `atelier-desk` (`ts/packages/desk`), links the tracker's core
and serves the Desk's API, whose types it owns in `desk/src/api/`. A web
app at `desk/` is the interface. One service per host carries both, reached
over the tailnet.

## Order of building

1. The mission page with its brief and debrief, the inbox, agents and the
   human's actions, on the redesigned records (mission atelier-z4cr).
2. The live repositories, what is proposed and in motion, the stop, and
   being told (atelier-v958); an agreed mission's stop from the Desk
   (atelier-yclc).
3. Health for real: the feed, the database, and causes written by a run.
4. Sessions for gardening and backlog passes, what changed since the human
   last looked, and notifications to a phone.
