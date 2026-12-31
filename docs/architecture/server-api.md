# atelier-server's API

What each route of [`atelier-server`](server.md) answers, field by field,
and the rules behind the answers. The follow-up card routes under
`/api/v1/cards` are in [The cards API](server.md#the-cards-api).

The response types are in `ts/packages/server/src/api/`, one file per type,
written by hand, and T3 Code's Atelier frontend reads them.
`ts/packages/server/test/contract.test.ts` checks each answer against its
type, so a field that is missing, undeclared or of the wrong type fails it.
`ts/packages/server/test/frontend-requests.test.ts` holds the answer to every
request that frontend sends.

## What every route does

- Every route here answers `GET` and `HEAD`. Another method on one is 405.
  A path that is no route is 404, whatever its method and whether it is under
  `/api` or not.
- A request whose `Host` names none of the configured `hosts` is 403 before
  anything else is looked at.
- Answers are JSON. Every refusal is `{ "error": "<text>" }`: 400 for an ID,
  a path or a parameter that does not validate, 404 for an unknown
  repository, record or route, and 500 for a read that failed. Some of the
  texts say Desk, the name of the web app this server once served, because
  what a client reads was left as it was.
- Times are RFC 3339 strings, and enums are the words the records use, such
  as `in_review`.
- `{repo}` and `repo` are the name `/api/repos` gives a repository, and an ID
  must read `<slug>-<suffix>`. A thread identity is always a query
  parameter, never part of a path, since it can hold `/`, `:` and `%`.
- Views are computed for the configured `caller`, never for a value from the
  request.

| Route | Gives |
| --- | --- |
| [`GET /api/repos`](#get-apirepos) | Each repository with its counts |
| [`GET /api/repos/{repo}/missions`](#get-apireposrepomissions) | The repository's open missions, or with `?done=true` its finished ones |
| [`GET /api/repos/{repo}/missions/{id}`](#get-apireposrepomissionsid) | One mission: sections, documents, items, plan reviews, threads, its pull request and its stop |
| [`GET /api/repos/{repo}/missions/{id}/history`](#get-apireposrepomissionsidhistory) | The commits that changed the mission's records and its items' |
| [`GET /api/repos/{repo}/doc?path=<path>&at=<commit>`](#get-apireposrepodocpathpathatcommit) | One Markdown file at the base's tip, or at `at` |
| [`GET /api/repos/{repo}/items/{id}`](#get-apireposrepoitemsid) | One item in full |
| [`GET /api/inbox`](#get-apiinbox) | What waits on the human, in every repository, and the news |
| [`GET /api/threads`](#get-apithreads) | T3 Code's live threads, each with what it holds in the records |
| [`GET /api/records/{id}`](#get-apirecordsid) | What an ID names, in whichever repository holds it |
| [`GET /api/ties?thread=<identity>`](#get-apitiesthreadidentity) | Every record that names a thread, and whether each tie is current |
| [`GET /api/thread?id=<identity>&full=1`](#get-apithreadididentityfull1) | Any thread T3 Code knows, live or ended; with `full`, its latest run and line |
| [`GET /api/sidebar`](#get-apisidebar) | Every open mission in every repository, with the threads on it and on its items |
| [`GET /api/launch?repo=<repo>`](#get-apilaunchreporepo) | What can start, what waits on the human and what moves, in one repository |
| [`GET /api/history?repo=<repo>&days=<n>&ids=<id,...>`](#get-apihistoryreporepodaysnidsid) | The records' steps, read from commit subjects |
| [`GET /api/checks?repo=<repo>&pr=<number>`](#get-apichecksreporepoprnumber) | CI on a pull request |
| [`GET /api/roadmap?repo=<repo>`](#get-apiroadmapreporepo) | The open items in no mission |
| [`GET /api/programs`](#local-program-reads) | The configured program repositories, or with `?repo=<repo>` one's published program summaries |
| [`GET /api/proposed`](#get-apiproposed) | Proposed plans and record changes on branches, in every repository |
| [`GET /api/motion`](#get-apimotion) | Started items and missions in progress, with their threads |
| [`GET /api/disputed`](#get-apidisputed) | What `atelier list --disputed` gives, with each side's model |

No client calls `/api/threads`, `/api/checks`, `/api/proposed`, `/api/motion`
or `/api/disputed` since the web app went. atelier-l358 decides whether they
stay.

## How a response is read

Records are read through `@atelier/core`, from commits and never from a
working tree, so a settlement or an edit not yet committed is not shown. Every
item and mission is read from the base, from the branch named for it, local or
the forge's as last fetched, and from every other unmerged branch Atelier's
names cover. Core picks the copy that counts: the base's once it is finished,
else the one on the record's own unmerged branch, else the base's, else that
of the first branch that adds it. A mission that the forge's base holds
dropped is read as dropped.

A response is kept while the checkout's `HEAD`, the tips of its local and
remote-tracking branches and the clone's `atelier.*` settings are unchanged. A
commit, a fetch or a change of trust builds it again, with no restart. T3
Code's threads, pull requests and the time of the last fetch are not kept with
it: each request joins them, so none is older than the last poll or fetch, and
no request waits on either.

A record that does not read is named, since a list without it would be short
with no word of why:

- `/api/repos`, `/api/inbox`, `/api/sidebar`, `/api/proposed`, `/api/motion`
  and `/api/disputed` give the repository an `error` and leave the rest of its
  row empty.
- `/missions`, `/api/launch` and `/api/roadmap` are 500 for that repository.
- The page of the mission or item that does not read is 500. The
  repository's other pages still answer.

Every response for one repository read from its records has `commit`, the
base's tip it was read at; `/api/repos` gives each row's as `base_tip`. It
also has `fetched {remote, at, error, every_seconds}`, as has each row of
`/api/repos`, `/api/inbox`, `/api/proposed`, `/api/motion` and
`/api/disputed`:

| Field | What it is |
| --- | --- |
| `remote` | The remote the server fetches: the forge's, else `origin`; `null` when there is neither |
| `at` | When the clone last fetched, by the server or anything else (the newest `FETCH_HEAD`) |
| `error` | Why the server's last fetch, or its last read of the forge's pull requests, failed |
| `every_seconds` | The configured `fetch_seconds` |

`/api/sidebar`, `/api/launch`, `/api/history`, `/api/roadmap` and the document
read have no `fetched`, and all of those but the document read have no
`commit`.

## Cross-origin reads

A page of another origin can read part of the API when the configuration
lists its origin: `read_origins = ["t3code://app"]`, above any TOML table,
then a restart. This trusts **every frontend** loaded at that origin with
repository paths, record contents and thread details. Leave the list empty
unless those frontends are trusted. A desktop app built in development mode
has an origin of its own, `t3code-dev://app`. A web client needs its exact
HTTP(S) origin, with any port that is not the default and no trailing slash.
Wildcards and `null` are refused.

Send simple GET requests with credentials omitted. On an exact match the
server sets `Access-Control-Allow-Origin` to that origin, and `Vary: Origin`,
on the reads below and on their errors. Only the query forms shown are
shared, in the order shown and with nothing more. Paths are relative to
`/api/`.

- `repos`, `inbox`, `sidebar`, `motion`, `records/{id}`,
  `repos/{repo}/missions`, `repos/{repo}/missions/{id}` and
  `repos/{repo}/items/{id}`
- `launch?repo=…`, `roadmap?repo=…`, `checks?repo=…&pr=…`,
  `history?repo=…&days=…` and `history?repo=…&ids=…`
- `thread?id=…`, `thread?id=…&full=1` and `ties?thread=…`

T3 Code Nightly strips the `Origin` header from its main window's requests.
When the header is absent the server can answer with the grant for
`t3code://app` alone, and only when it is configured; Chromium still checks it
against the page. A literal `Origin: null` never gets it.

The setting grants no credentials and answers no preflight, and the Host
check still applies. It controls what a browser lets a page read, not who can
connect.

## Repositories, missions and items

### `GET /api/repos`

`repos[]`, one for each repository served:

| Field | What it is |
| --- | --- |
| `name`, `path` | The name it is served under, its directory's, and that directory |
| `slug` | The tracker's slug, from the base's configuration. Absent when the repository does not read |
| `identity` | Its `origin` as `host/path`, lower case, with no scheme, user, port or `.git`, such as `github.com/spadaval/atelier`: the key T3 Code gives a project's repository. `null` without an `origin`, or for one with no host, such as a local path. |
| `base`, `base_tip` | The base branch and its tip |
| `in_progress` | How many agreed missions have a started item |
| `proposed` | How many missions are proposed |
| `waiting` | How many open items are labelled needs-human, as `atelier list --needs-human` lists them |
| `error` | Why the repository does not read; the other values are then `null` or `0`. `null` when it reads |
| `fetched` | As above |

Beside `repos`: `built_from`, the commit the server was built from or
`unknown`, and `caller`, the name the human acts under.

### `GET /api/repos/{repo}/missions`

`missions[]`, in ID order: every mission that is not done or stopped, the
proposed ones included. With `?done=true`, the done and stopped ones instead;
a stop that is still pending stays with the first.

| Field | What it is |
| --- | --- |
| `id`, `title`, `status`, `labels`, `lead`, `created_at` | As the copy of the record that counts holds them |
| `state` | `proposed`; `open`, once agreed; `stop_pending` or `stopped` ([When a stop counts](#when-a-stop-counts)); or `done` |
| `branch` | The ref the record was read from, a branch or `<remote>/<branch>`; `null` for the base |
| `in_progress` | Agreed, with an item started |
| `begun` | An item of it is started or done |
| `counts[] {status, count}` | Its items for each status, in the order of the lifecycle. A status with none is left out |
| `waiting[]` | The IDs of its unfinished items labelled needs-human |

`loose` counts the items in no mission that are not done or dropped (with
`?done=true`, those that are). An item filed on a branch that has not merged
is not counted, though `/api/roadmap` lists it (atelier-h7e9).

### `GET /api/repos/{repo}/missions/{id}`

One mission, on the base or on a branch, as `atelier show <mission>` reads it.

| Field | What it is |
| --- | --- |
| `mission` | Its row, as above |
| `sections[] {heading, markdown}` | Why, Outcome, Success criteria, Scope, Authority and Result, those it has |
| `dropped` | Why it was dropped, else `null` |
| `read_at` | The commit its record and documents were read at: the tip of the branch it was read from, else the base's |
| `pull_request {number, url, state}` | The pull request of the branch it was read from. For one read from the base that is not proposed, that of the branch its ID names, which the merge deleted. `null` when the forge's last list has none |
| `round {round, reviews[] {name, reviewer, model, verdict}}` | The last round of its plan's review; `null` before one |
| `stop_on` | For a stop that waits to merge, the unmerged branch that drops the agreed mission |
| `stop_commands[]` | For an agreed mission, the commands that stop it, to run in a checkout |
| `documents[] {path, title}` | Every file in its directory but `mission.md` and `reviews/`, at `read_at`. `title` is its first `# ` heading, else its file name. Read one with `/doc` and `at` set to `read_at` |
| `items[]` | Its items, each as an [item row](#an-item-row) |
| `plan_reviews[]` | Each as a [review](#a-review) |
| `plan_changes[]` | Each change to its plan that has not merged, as a [plan standing](#a-plan-standing): the proposal of a proposed plan, and each amendment of an agreed one |
| `threads[]` | The [agents](#an-agent) of the mission itself (planners, lead and plan reviewers, with `item: null`), then those of each of its items, with `item` naming it |
| `t3` | Whether T3 Code could be read, as on [`/api/threads`](#get-apithreads) |

### `GET /api/repos/{repo}/items/{id}`

| Field | What it is |
| --- | --- |
| `row` | Its [item row](#an-item-row) |
| `mission`, `blocked_by`, `implementers`, `trivial`, `caused_by`, `created_at` | From its front matter |
| `ready {by, at}` | Who said go, in a record from before items were open; else `null` |
| `read_from` | `base` or `branch`: where the record was read |
| `body` | The whole Markdown |
| `goal`, `scope`, `report` | Those sections; `null` without one |
| `done_when[] {ticked, text}` | Its checklist, under `## Ready for review` or the older `## Done when` |
| `decisions[] {item, question, finding, answer, outcome}` | Its Decisions section, from before `escalate` was removed |
| `responses[]` | Its answers to findings: `{kind: "fixed", finding, commit}`, `{kind: "rebutted", finding, fact}` or `{kind: "not_built", finding, reason}`. A line that does not read is left out (atelier-vv54) |
| `reviews[]` | Each as a [review](#a-review) |
| `unsettled[]` | For a done item, the names of its deferred findings that nobody has settled |
| `threads[]` | Its [agents](#an-agent), each with `item: null`: implementers, reviewers and who answered its old questions |
| `t3` | As on [`/api/threads`](#get-apithreads) |
| `pull_request {number, url, state}` | The pull request of the branch it was read from; for a done or dropped item with none, that of the branch its ID names. `null` when the forge's last list has none |

### An item row

On a mission's page, in the inbox, the roadmap and `/api/motion`'s `ready`:

| Field | What it is |
| --- | --- |
| `id`, `title`, `status`, `priority`, `labels` | The item |
| `approval_note` | Present while an approval has open conditions: how many fixes are to make, and how many conditions wait on the lead |
| `needs_human` | Labelled needs-human |
| `waits_on_human` | Labelled needs-human and not finished |
| `startable` | It can start now. A needs-human item cannot |
| `cannot_start[]` | For an open item, why not, in core's words |
| `blockers[] {id, status}`, `waiting_on[]` | The items that block it, and the IDs of those not done |
| `holder`, `reviewer` | Who holds it, and, while it is in review, who holds this round's review |
| `started` | Someone holds it and has not finished |
| `needs[]` | For a started item, what its holder's next action still lacks |
| `next {action, command, unmet[]}` | The caller's next action on it; `null` when none is recommended. Each unmet condition is `{kind, resolver, decision, message}`, with a `reason` when an operation refuses |
| `decisions[] {by, kind, finding, message}` | The decisions someone owes on it, by `human`, `lead` or `reviewer` |
| `proposal {branch, reason}` | For an item the base does not hold yet, the branch that proposes it and why it cannot start until that merges |
| `branch {merged, name}` | The branch the record was read from, else the one named for it; `null` when there is none |
| `report_written`, `dropped` | Whether it has a Report, and why it was dropped |
| `approved_at` | When the approving verdict was committed, for an approved item |
| `ended {how, commit, branch}` | How a done item ended, as the base's history shows it, else `null`. `how` is `merged`, `closed`, `carried` by another branch's merge, or `unknown`. `closed` has no `branch`, and `unknown` neither `commit` nor `branch` |

### A review

Of an item, or of a mission's plan:

| Field | What it is |
| --- | --- |
| `name`, `round`, `commit`, `reviewers`, `model`, `verdict`, `created_at` | The review. `verdict` is `null` until it is given |
| `findings[] {name, title, recommendation, text}` | Its findings |
| `findings[].was`, `now`, `decided`, `settlement` | The finding of an earlier round it carries, what this round made of that, the outcome of an old decision, and how a deferred one was settled |
| `findings[].open` | A fix-now finding that nothing has closed |
| `findings[].deferred` | Deferred, and not settled |
| `findings[].discharged_in` | The fix commit accepted when an item approved on conditions merged. Absent on others |
| `findings[].answer` | On a plan review, the planner's answer: `{kind: "fixed", commit}` or `{kind: "declined", reason}`. Absent without one |
| `changed_since[]` | On a plan review, the plan's paths that differ between the commit reviewed and `read_at`; `null` when the clone lacks that commit. Always `null` on an item's review, which never has the type's `comparison_conflicts` or `comparison_error` |

A plan's findings are answered by name. A finding the planner owes an answer
is open whatever a later round, or an answer to a later finding, says of it,
and one that is answered is closed.

### A plan standing

Where one unmerged change to a mission's plan stands for its merge, as
`atelier merge` judges it. A proposal needs two independent verdicts on its
first round and an amendment one on its own, and each needs the planner's
answer to every fix-now finding of that round. A later round advises and
changes none of it.

| Field | What it is |
| --- | --- |
| `branch`, `head` | The ref the change was read from, and its tip |
| `amendment` | It amends an agreed mission, rather than proposes one |
| `round` | The round its merge is judged on |
| `reviews[] {name, reviewer, verdict, not_counted}` | That round's reviews. `not_counted` says why a verdict does not count, and is `null` on one that does |
| `counted`, `required` | How many verdicts count, and how many the merge needs |
| `fixed`, `declined[] {name, title, reason}`, `unanswered[] {name, title}` | That round's fix-now findings by the planner's answer. One with no answer holds the merge |
| `changed[]` | What of the plan changed since the first review that counts. It needs no new review |
| `requirements[]` | What is still outstanding, each a condition that names who resolves it |
| `ready` | `merge` would find the reviews and answers complete. CI and the merge checks are `merge`'s alone. False where `refused` is set |
| `refused` | Why `merge` refuses the change on this branch whatever its reviews say: the branch is an item's, or is named for an ID that is no record. Absent otherwise |

A branch changes a mission's plan when it changes the mission's directory or,
until the plan is agreed, an item that is in the mission where the branch left
the base or at its tip. The mission is agreed when the commit the branch left
the base at holds it, so a branch from before that still proposes it. A branch
that removes or drops the mission has no standing. The server restates this
rule, which `merge` reads from core (atelier-lmwb).

### An agent

An identity a record names, in one role: `identity`, whole, as the record
holds it; `role`, one of `planner`, `implementer`, `reviewer`, `lead` or
`decider` (who answered an old question); `item`; and `thread {title, status,
provider, model, link}` when T3 Code lists the identity as a live thread, else
`null`. An identity named in two roles is listed once for each.

### `GET /api/repos/{repo}/doc?path=<path>&at=<commit>`

`{commit, path, markdown}`: any Markdown file of the repository, whole, at the
base's tip or at `at`, a commit's full 40-digit ID. `path` is from the
repository's root. `.` and `..` are resolved, and one that leaves the root or
does not end in `.md` is 400. The answer's `path` is the resolved one, and
links in `markdown` are relative to it. A file or commit that is not there is
404.

### `GET /api/repos/{repo}/missions/{id}/history`

`actions[]`, oldest first: the commits that changed the mission's records and
those of each item in it, on the base, the local branches and the forge's. A
merge commit is listed only when it passed a rule. A commit that changed two
of the records is listed once for each. An ID that is no mission's is 404.

| Field | What it is |
| --- | --- |
| `timestamp`, `commit` | The commit's time, in UTC, and its first 12 digits |
| `id` | The mission, or the item of it |
| `action` | The first word of the commit's subject, in lower case |
| `detail[]` | The subject |
| `skips[]`, `skipped_by` | Each rule the commit passed, as `<rule>: <reason>`, and the thread that passed them |
| `thread` | Always `null` |

`passed_over[]` is always empty: core skips a version of a record that does
not read, without naming it. Records have no history from before their
conversion at the cutover.

## Across repositories

### `GET /api/inbox`

`repos[]`, each with `repo`, `commit`, `error`, `fetched` and:

| Field | What it is |
| --- | --- |
| `needs_human[] {mission, mission_title, items[]}` | The open items labelled needs-human, as `atelier list --needs-human` groups them: by mission, then those in none |
| `proposed[]` | The proposed missions, as mission rows. They wait on nobody, and are here because the human can stop one |
| `threads[]` | The live threads whose T3 Code status is `waiting` and that hold something in this repository, as on `/api/threads` with only this repository's `holds` |

Beside `repos`: `t3`, and `news[] {repo, mission, title, kind, at}`, the last 50
plans the server saw `proposed` or `merged`, newest first
([Being told](#being-told)).

### `GET /api/sidebar`

`repos[]`, each with `repo`, `missions[]`, and `error` only when the
repository does not read. A mission is listed while it is proposed, or agreed
and open.

| Field | What it is |
| --- | --- |
| `missions[].id`, `title` | The mission |
| `missions[].state` | `in_progress` (agreed, with an item started), `agreed` or `proposed` |
| `missions[].done`, `total` | Its items done, and all its items |
| `missions[].waiting` | Its items that wait on the human, plus the threads on it or its items that T3 Code's last poll shows `waiting` |
| `missions[].threads[] {identity, role}` | Its lead, planners and plan reviewers |
| `missions[].items[] {id, title, status, threads[]}` | Each item, with its implementers and reviewers as `{identity, role}` |

### `GET /api/records/{id}`

What an ID names, for a client that has an ID and no repository:
`{repo, kind, id, title, status}`. `kind` is `item` or `mission`, and `status`
is as the copy of the record that counts holds it. Repositories are searched
in the order they are served, and the first that holds the ID answers. One
that does not read is passed over. An ID that names nothing is 404.

### `GET /api/ties?thread=<identity>`

Every record that names a thread identity, whether or not T3 Code lists the
thread as live. A missing or empty `thread` is 400. An identity no record
names gets `ties: []`, not 404.

| Field | What it is |
| --- | --- |
| `thread` | The identity asked about |
| `ties[] {repo, kind, id, title, status, role}` | One for each record and role that names it, in every repository served, items before missions within each |
| `ties[].current` | Whether the identity works on the record now |

A tie is current for:

- the last implementer of a started item;
- the reviewer of an item's latest round, while the item is in review and no
  review of that round has a verdict;
- the lead and the planners of a mission that is not done or dropped, and the
  reviewers of its plan's latest round while a review of that round has no
  verdict.

Every other tie is not: a replaced implementer, a reviewer of a closed round,
who answered an old question, and any tie to a done or dropped record.

### `GET /api/proposed`

`repos[]`, each with `repo`, `commit`, `error`, `fetched` and:

| Field | What it is |
| --- | --- |
| `plans[] {mission, amends, pull_request, round, standing}` | One for each unmerged change to a plan, on any branch: the proposal of a proposed mission, or an amendment of an agreed one (`amends: true`). `mission`, a mission row, and `round` are read from the branch that makes the change, and `pull_request` is that branch's. `standing` is its [plan standing](#a-plan-standing), `null` for a proposed mission whose plan no branch changes |
| `changes[] {branch, pull_request, records[] {kind, id, title, change}}` | By branch, every other record that an unmerged branch `added`, `changed`, `dropped` or `removed` |

A started item's own branch, and a proposed plan's, are not among `changes`.
An agreed mission's own branch is there when it drops the mission, or changes
its record without amending the plan, such as its lead.

### `GET /api/motion`

`repos[]`, each with `repo`, `commit`, `error`, `fetched` and the fields
below, and `t3` beside them.

| Field | What it is |
| --- | --- |
| `items[] {id, title, status, approval_note, mission, branch, holder, reviewer}` | Each started item. `branch` is the ref its record was read from, and `holder` and `reviewer` are [agents](#an-agent) |
| `items[].changed_at` | When that branch last had a commit |
| `missions[] {mission, lead}` | Each agreed mission with a started item, as a mission row, and its lead as an agent |
| `ready[]` | Up to five open items that can start now, as item rows, highest priority first and then by ID |

An agent whose `thread` is `null` is not running in T3 Code only if `t3` has a
list to judge by: `reachable`, or an `age_seconds` from before a failed poll.

### `GET /api/disputed`

`repos[]`, each with `repo`, `commit`, `error`, `fetched` and what `atelier
list --disputed` prints, and `t3` beside them.

| Field | What it is |
| --- | --- |
| `rebuttals[] {item, mission, finding, title, fact, implementer, raised_by, judged[] {finding, judged, reviewer}}` | Each finding its implementer rebutted, and each later finding that judged it |
| `plans[] {mission, round, reviews[] {name, reviewer, verdict}}` | Each round of a plan's review whose reviewers' verdicts differ |
| `declined[] {mission, finding, title, reason, raised_by, planner}` | Each plan finding its planner declined |

`implementer`, `raised_by`, `reviewer` and `planner` are each a side,
`{identity, model, provider, link}`, or `null`. `model` is the one the review
records, else T3 Code's for the thread. T3 Code's values are there for any
thread it has listed since the server started.

## One repository

### `GET /api/launch?repo=<repo>`

What can start now, what waits on the human and what is in motion.

| Field | What it is |
| --- | --- |
| `ready[] {id, title, priority}` | `/api/motion`'s `ready` |
| `waiting` | How many things wait on the human: open needs-human items, proposed plans and `threads_waiting` |
| `threads_waiting[] {identity, title}` | Live threads that hold work here and that T3 Code shows `waiting` |
| `waiting_items[] {id, title}` | The first three of them: proposed plans, then needs-human items by priority |
| `in_motion[] {id, title, stage, age_seconds, holder, live}` | Each started item, those with a live holder first, then the most recently moved |

In `in_motion`, `stage` is `building`, `in review <round>`, `changes requested`
or `approved`, with the approval note when there is one. The round counts the
item's submits in the last 60 days of `/api/history`. `age_seconds` is since
its latest step there, else since its branch's last commit. `holder` is its
reviewer while it is in review, else its implementer, as `{identity, title}`;
`live` is whether that is a live thread. When the history cannot be read the
route still answers, with ages from the branches.

### `GET /api/history?repo=<repo>&days=<n>&ids=<id,...>`

`{repo, events[]}`: the records' steps, newest first, read from the subjects
of the newest 20,000 commits on the local branches and the fetched remote's.
`days` keeps the last `days` days, and `ids` the steps on those IDs.

It is approximate. A step committed under another subject is missed, and a
subject that only looks like a step is counted. It reaches back before the
cutover, where the records' own history does not. A step on two branches is
listed once. The `git log` behind it is stopped after 15 seconds, which is a
500. A `days` that is not a number is 400.

| Field | What it is |
| --- | --- |
| `commit`, `at`, `subject` | The commit, its time and its subject |
| `kind`, `id` | From the subject: `planned` (`Plan mission <id>`), `plan_review` (`Review the plan of <id>, round <n>: <verdict>`), `started` (`Start <id>`), `submitted` (`Submit <id> ...`), `review` (`Review <id>, round <n>: <verdict>`), `merged` (`Merge <id>: ...` or `Merge <remote>/<id> ...`), `readied` (`Ready <id>, <id> ...`, one for each, from before items were open), `closed` (`Close <id> ...`), `dropped` (`Drop <id>`) or `led` (`Lead <id>`) |
| `round`, `verdict` | A review's round, and its verdict in the subject's words, such as `changes requested`; otherwise `null` |
| `record`, `title` | `item` or `mission` and its title, where the repository holds the ID; otherwise `null` |

### `GET /api/checks?repo=<repo>&pr=<number>`

CI on a pull request, from `gh pr view <number> --json statusCheckRollup`,
given 15 seconds and kept a minute. A `pr` that is not a number of up to nine
digits is 400, and a `gh` that fails 500.

| Field | What it is |
| --- | --- |
| `checks[] {name, state}` | Each check's name, or its context, and its conclusion as GitHub words it (`SUCCESS`, `FAILURE`, `SKIPPED`, ...), or its status while it runs |
| `state` | `none` with no check; `failing` when one failed, errored, was cancelled, timed out or needs action; `passing` when every one succeeded, was skipped or was neutral; otherwise `pending` |

### `GET /api/roadmap?repo=<repo>`

`{repo, loose[]}`: every item in no mission that is not done or dropped, those
filed on unmerged branches included, as item rows.

### Local program reads

These two reads answer only on a listener bound to `127.0.0.1` or `::1`. The
server looks at the address the listener is bound to, never at a header. They
grant no cross-origin access, and are never cached. Any local process can
connect, so keep them out of network proxies.

Opt in with one table for each checkout. These two publish programs from an
Atelier project and from one that has only workflows:

```toml
[[program_repos]]
path = "/projects/catalog"

[[program_repos]]
path = "/projects/research"
branch = "main"
```

Without `branch` the server reads Atelier's accepted base. A checkout without
v3 records needs `branch`, the accepted local one: the tip of
`refs/heads/<branch>` is read, with no fetch and no switch. The checkouts'
directory names must differ. The list is independent of `repos` and `roots`:
a private project belongs in neither, since every other route serves those.

- `GET /api/programs` gives `{repos: string[]}` in the configuration's order,
  and opens no checkout.
- `GET /api/programs?repo=<name>` takes one exact name. Any other query is
  400, and an unknown name 404. A repository served only through `repos` or
  `roots` gives `enabled: false`. A base or branch that does not read is 500.
- A detail response has `repo` and `commit`. Each entry of `programs` gives
  the title, state, direction, current focus, rationale, outcome, mission
  references, and its questions, experiments and decisions. An open question
  has status `open`. A mission reference names a repository or
  owner/repository and an ID, and the server never follows it.
- The server reads only regular `.atelier/work/<id>/item.yaml` blobs from that
  commit and checks them with the built-in `programWorkflows` schemas and link
  rules. It never loads `atelier.ts`. The summary leaves out actors, history,
  evidence, mission notes, Markdown bodies and companion files, and replaces a
  field that holds a recognizable local path with `[path omitted]`. It cannot
  detect other secrets, so publish only projects whose summary text is
  suitable for local readers.
- `incomplete: true` warns that some records or links were left out:
  unreadable YAML, aliases, broken links, unsafe mission references, and
  records beyond the limits of 512 files, 128 KiB a file and 4 MiB in all.
  What is valid is still given. An enabled, complete, empty list means that no
  standard program was published at that commit.

## Threads

### `GET /api/threads`

T3 Code's live threads that nobody has settled, in every project, subagents
included. Live is `preparing`, `queued`, `starting`, `running` or `waiting`,
and `waiting` is T3 Code's word for a thread that waits on a person.

| Field | What it is |
| --- | --- |
| `threads[].id`, `title`, `status`, `provider`, `model`, `parent`, `pull_requests[] {repository, number, url, state}`, `link`, `updated_at` | T3 Code's `threadId`, `title`, `status`, `providerInstanceId`, `model`, `parentThreadId`, `pullRequests`, `link` and `updatedAt` |
| `threads[].holds[] {repo, kind, id, role}` | What its identity is tied to in the records, over every repository served, current or not |
| `t3 {reachable, age_seconds, error}` | Whether the last poll read the list; the age in seconds of the list served, `null` before one is read; and why the last poll failed, or that the configuration has no `[t3]` table |

The server polls the list every 10 seconds on a timer of its own and keeps it
in memory, so no request waits on T3 Code for it. A poll that fails keeps the
last list, which is then served with its age. Every sixth poll also reads T3
Code's last 100 threads of any status, for the provider, model and link of
threads that have ended.

It reads T3 Code through its MCP server (`t3_thread_list` and
`t3_thread_read`), with a token it gets by running the configured command as
`auth session issue --subject mcp-client --scope orchestration:read --ttl 1h
--label atelier-server --json`. That scope reads threads and can do nothing
else. The token is held in memory only: it is never logged, written to disk,
or put in a response or an error. One within two minutes of its expiry, or
that T3 Code refuses, is replaced and its session revoked. Stopping the server
revokes the one it holds.

### `GET /api/thread?id=<identity>&full=1`

Any thread T3 Code knows, live or ended. A live one is answered from the last
poll. Any other is read from T3 Code and kept a minute, an unknown one as
long. With `full=1` the thread is always read, and kept 20 seconds. At most
500 threads read this way are kept.

An identity that is empty, longer than 512 characters or holds a control
character is 400. A thread T3 Code does not know is 404, and so is any that is
not in the last list while T3 Code is not configured or cannot be read.

| Field | What it is |
| --- | --- |
| `id`, `title`, `status`, `updated_at`, `parent`, `model` | T3 Code's |
| `live` | Whether the last poll listed it |
| `started_at` | With `full=1`, when its newest run started, else when it was made; otherwise `null` |
| `last_line` | With `full=1`, its newest assistant message or tool call in one line of at most 160 characters, a tool call as `<tool>: <argument>`; otherwise `null` |
| `pending_requests` | How many requests of the human, such as approvals, it has pending. `null` for a live thread answered from the last poll, since T3 Code's list does not give it (atelier-3zh2) |

### Tying a thread to a record

A record holds a thread's identity in five places: an item's `implementers`,
the last of whom holds it; a review's `reviewers`; a mission's `lead`; its
`planners`; and the `Answer by` line of an old question. Under T3 Code the
identity is `T3CODE_THREAD_ID`, the thread's `threadId`, and the server
compares the two whole. An identity that is no T3 Code thread, such as a
Claude Code session ID, `human` or a Codex subagent's `<parent>/<thread>`, has
no `thread`, and is never split to find its parent.

Nothing else can make the join. T3 Code gives `branch: null` for a thread that
works on a branch in a worktree, its project names one checkout while its
threads work in others, and a title is only text. So a live thread that no
record names is tied to no repository: it is on `/api/threads` with empty
`holds`, and in no inbox.

## Fetching

The tracker's commands fetch no more than the base and a lost claim's branch
([No command fetches](../design.md#where-each-command-writes)). The server
fetches for the human, so that work pushed from another clone shows up. Every
`fetch_seconds` it runs `git fetch --quiet --prune` of one remote in each
served repository, with no prompt and for at most two minutes. The remote is
the forge's, as the base's configuration names it, else `origin`; a repository
with neither is not fetched. A fetch writes only remote-tracking refs and
`FETCH_HEAD`, never a checkout. One that fails keeps the refs as they were and
shows in `fetched.error`.

Where the forge is GitHub's, the same round reads its last 200 pull requests
of any state and up to 1,000 open ones with `gh pr list`. It keeps the newest
of each list for each head branch, the open ones apart, so a newer closed one
never hides an older open one. A branch missing from the open list counts as
having none only when that list held fewer than 1,000. A list that fails keeps
the last. After each round the server looks for news. With `fetch_seconds = 0`
it fetches nothing, reads no pull request, and looks for news every five
minutes.

## When a stop counts

The server makes no stop. It reads one that `atelier drop` made.

- **A proposed plan**, dropped on its own branch, is `stop_pending` until the
  drop is on the forge's copy of the branch and a list of pull requests read
  with the branch at that tip shows its pull request closed, or none. Then it
  is `stopped`. A list says nothing of a branch that has moved since, so a
  drop pushed after the last list is pending until the next one. Without a
  GitHub forge there is no list to wait for.
- **An agreed mission** is `stop_pending`, with `stop_on` naming the unmerged
  branch that drops it, until that branch merges, whatever its pull request
  says. It is `stopped` once the base, or the forge's base as last fetched,
  holds it dropped.

## Being told

The human can stop a mission early only if they hear of it. After each round
of fetches the server compares each repository's missions with what it saw
last:

- a mission proposed now that was neither proposed nor agreed before is news
  that a plan was proposed;
- a mission agreed now that was not before is news that it merged, whether or
  not a look saw it proposed, so one proposed and merged while the server was
  down is still told.

The first look at a repository remembers and tells nothing. A repository with
a record that does not read is not looked at in that round. What the server
has seen, and the last 50 pieces of news, are in `<state>/news.json`, so a
restart tells nothing twice.

Each piece is listed in the inbox's `news` and, with a `[notify]` table, sent:
the server runs the configured command with two more arguments, a title
("Plan proposed: <title>" or "Plan merged: <title>") and a line of text. A
command that fails is logged, and the news stays in the inbox.

`ts/service/notify-mail`, which the installer puts beside the server, is such
a command. `command = ["~/.local/share/atelier-server/notify-mail",
"personal"]` mails the human from the Gmail account that `gog` knows by the
alias `personal`, to the same address. The address is looked up in `gog`'s
keyring, so the configuration holds none. Mail from a person's account is
theirs to switch on, so a new configuration leaves `[notify]` commented out.

## Why it is shaped so

- Repository routes nest under `/api/repos/{repo}`, so a repository's name
  never collides with a route's.
- Documents are given whole, not split into sections: a mission's planning
  documents have no required shape, so lifting parts out would be a rule only
  this server had.
- Pull requests are read on the fetch timer, one list for each repository, so
  no page waits on the forge.
- Threads are polled as a list and joined here, so a page needs one request
  for its agents.
