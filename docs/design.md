# Atelier: design record

This is Atelier's one design record, edited in place to match the code. It
replaced the ADRs on 2026-11-11, and its [Decisions](#decisions) carry those
of theirs that still govern. The product behaviour it serves is in the
[product specification](product.md). Where this page and the binary
disagree, the page is wrong and is corrected.

One exception stands while mission atelier-to83 runs. Its branch model,
under which only a merge writes the base, was written here on 2026-11-13
before any code changed, so that each of the mission's items is built
against reviewed text. Until an item has merged, the parts of this page it
covers describe what it will build, not what the binary does.

A second exception stands until this record is rewritten for the Bun build.
The tool in this tree is that build, in `ts/` (mission atelier-lbf7). The
first host has run it since 2026-12-24, and only the work host still runs
Rust 0.10.0 (atelier-7w9s). The Rust workspace was removed (see [Workspace
and crates](#workspace-and-crates)), but where a section names no file under
`ts/`, the commands, merge and log it describes are still those of Rust
0.10.0, so some name forms the Bun build refuses, such as `merge --trivial`
and `log --component`. [`rust-differences.md`](rust-differences.md)
lists every difference and is right where the two disagree;
`ts/README.md` is the Bun build's reference.

## How the tool was rewritten

The aim was better code, not more code. The tool was rewritten in full, in a
fresh workspace beside the old one. Nothing new depended on anything old.
One reviewed change then deleted the old workspace and put the new one in
its place, and the cutover converted the records. No compatibility layer
was built: no binary reads both record layouts.

A piece of the old code was copied across only when its behaviour was
wanted as it was. The item that copied it named it, trimmed what the new
tool did not call, and it was reviewed as new code. Everything else was
written new.

Non-test Rust is reported at the end of each mission as an indication. It is
not a limit, and no item is shaped to hit a number.

## Why a full rewrite, and what made it safe

This was the tool's third rebuild, and 31% of the Rust ever written here
had survived, so the choice needed its reasons stated.

- The record layout changed under every command at once, so the command
  layer could not be replaced piece by piece.
- What would have stayed in place was small, and it was bound to types that
  went away: the forge code took the workflow policy's config, and the merge
  code took the workflow policy and the record index.
- A fresh workspace could not grow a dependency on the old one by accident,
  and the switch became deleting one directory.

What was different from the earlier rebuilds: the scope was two reviewed
specifications, fixed before any code; the old tool kept tracking the work
until the new one was rehearsed on every repository; the scorecard has a
baseline to judge the result against; and the list of what was tried and
removed is in this document.

## What came from the old code

The old tool had 48,988 non-test lines of Rust in six crates, and 59,627
lines of tests, of which 50,438 were CLI integration tests. None of it was
edited by the rewrite. It was deleted whole at the switch.

| Area | Lines in the old tool | In the new tool |
| --- | --- | --- |
| Record parsing, validation and index | 7,930 | Written new. Front-matter splitting was copied with one change, so that it keeps a record's body byte for byte where the old code stripped a newline at each end. ID generation was copied from `record_id.rs`. |
| Merge, gates, freshness, light path | 6,190 | Written new. Copied and put on the new types: the merged-tree checkout, the merge commit and the push from `merge.rs` and `merge_push.rs`, and the protection around them described under The forge. |
| Issue and work views and output | 5,304 | Written new, as `status`, `show` and `list` |
| Missions, brief, debrief, criteria | 4,753 | Not carried over. The Desk added the views its pages need (atelier-z4cr) |
| Review and findings | 4,669 | Written new, as `review` and `verdict` over one file per review |
| Site, Rust and web | 4,926 | Not carried over. Deleted with the old workspace; the Desk replaces it (see Decisions) |
| Workflow policy | 3,418 | Not carried over; a short config section replaces it |
| Status, land and hooks | 2,438 | Written new. The harness hook installer was copied. |
| Prune and history | 2,410 | Not carried over |
| Evidence | 1,931 | Not carried over |
| Bundle | 1,665 | Not carried over |
| Forge and CI (`atelier-app/src/forge.rs`) | 1,202 | `forge.rs`, 382 lines, was copied with its contract tests, and takes the new config |
| Git and shell adapters (`commands/git.rs`, `git_freshness.rs`) | 3,501 | Copied: the Git calls the new commands use, and the object reader, which reads files at a pinned commit through one `git cat-file --batch` process and reports a missing path, a non-regular file and a failed subprocess. The record loader on top of it was written new; the old one was bound to types that went. |
| Migrate | 883 | Not carried over |
| Setup | 821 | The merging of hook settings into a harness's config was copied; what it installs is new, and it gained Git hooks and Codex hooks |

No old test was ported, except the contract tests that came with a copied
piece. The new tool has its own.

## Workspace and crates

**Retired on 2026-12-12 (atelier-zsqd).** The Rust implementation described
in this section, and named by Rust paths elsewhere in this record, was
removed from `master` once its TypeScript replacement in `ts/` (mission
atelier-lbf7) did everything it did. Git history keeps it: its last change
is 694df136d, and every commit from there to the first parent of
atelier-zsqd's merge holds the whole workspace, so `git switch --detach
694df136d` and `cargo build --locked -p atelier-cli` rebuild it. What its
comparisons with the replacement showed is recorded in `ts/parity/README.md`,
which needs no Rust to read. The hosts run its 0.10.0 release until a human
installs the replacement (atelier-en75). The rest of this section is how it
was built.

The tool was the Cargo workspace at the repository root, built to
`target/`. It had three crates under `crates/`:

| Crate | Owns |
| --- | --- |
| `atelier-core` | The core, which both programs call. `model`: the domain values, Mission, Item, Review, Finding, Status, Thread and Config, with no I/O. `records`: reading and writing the three record kinds and `config.toml`, from a checkout or from a commit; IDs; validation. The rest: the use cases, which are the status view, each lifecycle action (`actions`), the merge checks, cross-branch reads, the views the Desk reads; a repository opened by path (`Repo`); `git`, the one place a `git` program is started, for the core, the command and the Desk; `forge`, the one place `gh` is started: the GitHub calls of `submit`, `review` and `merge`, and the Desk's list and close of pull requests; the history of actions `log` prints; `components`, the component descriptors, their validation, discovery and cache, which merge checks a change selects and which components it touches; `footprint`, what an item changed, for `show` and `log --component`; the disagreements `list --disputed` prints; a mission's `drop`, as a function that returns what it did or a refusal as data; the refusal and skip policy, and the wording of the refusals and results of the actions here |
| `atelier-cli` | Arguments, dispatch, the cleanup after a merge (`cleanup`), the other commands' Git calls, made through `atelier-core`'s `git`, and their shell calls; `submit`, `review` and `merge`, which call the forge through `atelier-core`'s `forge`; output |
| `atelier-desk` | The Desk's server and its T3 Code client. Its fetch, clone and push go through `atelier-core`'s `git`, which it asks to prompt for nothing, and its pull requests through `atelier-core`'s `forge` |

`atelier-cli` and `atelier-desk` depend on `atelier-core`, and nothing
depends on the Desk. Inside the core, `model` uses nothing else of the
crate, `records` uses `model`, and the rest uses both.

Until 2026-11-14 the core was three crates, under the old tool's names:
`atelier-core` held what is now `model`, `atelier-records` what is now
`records`, and `atelier-app` the rest. Nothing used one without the others,
and the split put same-named files in different crates and helpers out of
reach of the crate below, so atelier-ni3d merged them as modules.

The tool was built in `next/`, a workspace of its own beside the old one,
with its crates at `next/crates/<name>/`, so that the switch moved them to
the root `crates/` without changing a path inside them. While both
workspaces stood, CI proved that nothing in the new one built from the old
the direct way: the job that built and tested `next/` deleted the root
`crates/` directory first.

`scripts/ci-jobs.sh` says which of CI's jobs a change needs, and holds each
one's paths. Since the Rust job went, the `ts` job builds and tests the
TypeScript tool and runs its `atelier check` on the records, and
`ts/packages/cli/test/dogfood.test.ts` compares the components
`atelier.ts` declares with that script's cases. The evals' job tests
Agent Factory's eval fixtures and harness against the Bun `atelier`.
`scripts/count_non_test_rust.py` counts the non-test Rust of a historical
commit.

The installed binary was `target/debug/atelier` in a build of the tree, or
`cargo install --path crates/atelier-cli --locked`. One installed binary
serves every repository on the host. The replacement installs with `bun
scripts/install.ts --prefix <dir>` from `ts/` (`ts/README.md`).

## Records

All records are Markdown with YAML front matter, `schema_version: 3`.
`atelier-core`'s `records` writes the front matter in one form: the fields in the
order shown, block style (`labels:` then `- review`, `ready:` then indented
`by:` and `at:`), absent values as `null`, and times in RFC 3339 with their
offset, UTC as `Z`; the examples below show the fields and their values,
not that layout. The body after the closing `---` line is kept byte for
byte, so a record it reads and writes back unchanged is the same file. An
unknown front-matter key or value is refused, naming the key. Headings and
field lines inside a fenced code block in a body are text, never read;
a fence opens and closes as in CommonMark.

### `items/<id>/item.md`

```yaml
schema: atelier.item
schema_version: 3
id: atelier-06jc
title: Put open findings in full in the review brief
status: building        # open building in_review changes_requested approved done dropped
mission: atelier-icv4   # optional; names a mission in the checkout
labels: [review]
priority: high          # critical high medium low
blocked_by: []          # each names an item in the checkout
implementers: [<thread>]  # start appends unless the thread already holds it; the last entry holds the item
ready: null             # who said go, in a record from before items were open; nothing sets it
trivial: null           # or the reason given to merge --trivial
caused_by: null         # on a bug: an item ID, or a commit hash of 7 to 64 hex digits
created_at: <time>
```

An unstarted item is `open`. A record from before 2026-11-22 says `draft`
or `ready`, and both read as `open` wherever an item is read (serde
aliases on `Status::Open`), in every repository the host's binary serves,
with no conversion. `Store::write_item` leaves a file that already reads as
the item it is given, so a command that changes nothing never respells one;
a command that changes the item writes `open` and keeps `ready`, whose `by`
`show` prints. Only `log` reads the old spelling, to print history as it
was written. A binary from before refuses `open` on an item by name, and
one such record on the base or on any named branch stops its `status` and
`list` for the whole repository; an installed `atelier-desk` from before
stops the same way, and an installed extension from before cannot draw an
open item. So a host installs the command, the Desk and the extension from
this tree before any of its repositories holds such a record.

Atelier normalizes Markdown on record writes by stripping trailing spaces
and tabs on each line and trailing blank lines. Nonempty output ends in a
single newline. `submit` and `publish` also normalize changed Markdown
records on the branch. `verdict` only trims records it writes. Unchanged
legacy records are left alone, and normalized comparisons keep whitespace
alone from invalidating approved requirements.

The item lives in a directory named for its `id`. Sections are `##`
headings: Goal, Ready for review, Scope, Report; Goal and Ready for review are
required. Older items use `## Done when` for the same checklist. Exactly one
checklist heading can appear. Writers preserve the heading on existing records,
and review briefs display either under `## Ready for review`. Renaming only the
heading preserves approval. `atelier-server` serves both as `ItemPage.done_when`.
Report has `### Validation` and `### Responses` subsections when
they apply. `atelier respond <finding>` writes the answer on the item's
branch. It validates the finding and the cited commit before changing the
file. `--fixed` defaults to HEAD and a condition's fix must follow the
verdict commit. Repeating the same answer is idempotent. Changing it
replaces that finding's answer and preserves other findings' lines,
including malformed ones. Responses holds one line per open fix-now
finding, optionally as a list item: `2-m2bn.1: fixed in <commit>`,
`2-m2bn.1: rebutted: <fact>` or `2-m2bn.1: not built: <reason>`. The
third says the finding is real and was not built, and why; on an open
fix-now finding it is the question to the mission's lead (see [Findings
not built](#findings-not-built)). An installed binary from before
2026-11-19 refuses it as a line of no form; an item without one reads as
it did.

A line of no form, or naming a finding in another form, is a problem of
that line and not of the record (atelier-zc9b): until then one such line
made every command on the item exit 2, which no skip passes.
`ItemDir::responses` gives the lines that read and
`ItemDir::malformed_responses` a problem for each other, quoting it with
the three forms. As a condition the problem names the record by its path
from the root, since a skip copies it into a commit. A malformed line answers nothing, so it is never taken
for a fix, a rebuttal or a `not built`, and it is never dropped silently:
`validate` reports it, so `check`, pre-commit and the check of a merged
tree do; `submit`, the item verdicts and `merge` have it as a condition
(`Condition::MalformedResponse`); `status` lists it while the item is
started, whatever it waits for, and shows it to the mission's lead. It is
a rule everywhere but at `merge`, which a skip cannot pass: the merged
tree must validate, and the line may be a question to the lead. `status`,
`show` and `review` work on the item throughout.

The front matter has no field for why an item ended without a merge, so
the body holds it. `drop` writes `Dropped: <reason>`, the reason on one
line, as the first line under `## Report`, before any other text or
subsection, adding the section at the end when the item has none.
`records` reads it back (`ItemDir::dropped`): the section's first
line that is not blank, when it starts `Dropped: `. `close` writes an
item's result first under `## Report` the same way.

**What `escalate` and `decide` wrote.** Until 2026-11-13 an item could
hold a `## Decisions` section, and a carried finding a `Decided:` line
(atelier-xbog removed both commands). No item in the repositories on this
host has either, but the binary still reads them, so a record written then
reads as it did. A Decisions entry is a `### <date>: <question>` heading
under Decisions. Its lines may name a finding (`Finding: 2-m2bn.1`); once
answered it has `Answer by <thread>: <answer>`, and then, for a finding,
`Outcome: defer` or `Outcome: no action`, which settles that finding: it is
no longer open, and with `defer` it is deferred. An `Outcome:` without a
`Finding:` and an answer is refused. An unanswered entry waits on nothing.
No Rust command writes an entry, and since atelier-v958 neither does the
Rust Desk. In the TypeScript replacement, core's `answerQuestion`
(atelier-r56m) writes one, with no finding and no outcome, for the human's
answer to an item labelled `needs-human`, and removes the label in the same
commit. The Desk's item page called it until that page went (atelier-ey7h),
and nothing does now.

### `missions/<id>/mission.md`

```yaml
schema: atelier.mission
schema_version: 3
id: atelier-xxxx
title: ...
status: open            # open done dropped
labels: []
lead: null              # a thread, set by lead; attribution, not a lock
planners: [<thread>]    # start --mission sets it; submit by another thread appends
created_at: <time>
```

The mission lives in a directory named for its `id`. Sections are `##`
headings: Why, Outcome, Success criteria (optional), Scope, Authority,
Result; Outcome is required, and `check` says when Why is empty, since it
names whose direction the mission started from. `drop` writes `Dropped:
<reason>` first under `## Result`, as on an item, and `MissionDir::dropped`
reads it. Its plan reviews are review files under `reviews/`, read and
validated as an item's are. Planners use `atelier respond <finding> --fixed` or
`--declined '<reason>'` on the proposal or amendment branch. When a
finding name is ambiguous on a backlog branch, `--mission <id>` selects
its mission. The answer goes under the top-level `## Plan responses`.
Older readers ignore this section and still read an empty Result on a
proposal. `notes.md` holds the lead's notes, and
`architecture.md` and `decisions.md` hold living technical contracts and
DACI decisions; none of the three are part of the plan. Any other
file in the directory is a planning document with no required shape, and is
not read.

Proposed and agreed are not stored. A mission whose record says `open` is
proposed when it is read from a branch that has not merged, and agreed when
it is read from the base. The record stores `created_at`. For history, `log`
reads the time of the commit that added it.

**The old form.** Until the rollout (atelier-ql64) has converted every
repository on the host, the binary reads a mission written in the form
above it, with the `ready` field and the statuses `draft` and `ready`. It
reads `status: ready` as `open` and ignores the old `ready` field. It reads
`status: draft` as proposed even on the base. Leading it, closing it or
starting its items waits until the rollout moves it to its branch or the
reviewed plan merges. A missing `planners` reads as none, so any thread
may review such a plan. When a command next writes an old `ready` record
it writes the new form: `open` for `ready`, the old `ready` field left out,
and `planners` added. An old `draft` has no new form that keeps it
proposed outside a branch, and writing it as `open` on a record-only change
would make it agreed without its plan reviews. So every command but `drop`
refuses to write an old `draft` mission, naming the rollout; `drop` writes
it as `dropped` in the new form. The rollout moves each old draft onto a
branch named for it, where it is `open` and proposed and goes through its
plan reviews. `check` reports a record in the old form as old, not as a
problem, so the pre-commit hook lets one stay as it is. The version stays
3: the two forms differ only in these fields, and an installed binary that
predates the change refuses `open` and `planners` by name, which says what
to install.

### `reviews/<round>-<suffix>.md`, under an item or a mission

```yaml
schema: atelier.review
schema_version: 3
round: 2
commit: <sha reviewed>
reviewers: [<thread>]   # review appends; the last entry holds the review
model: gpt-6.1-sol      # or null; set by verdict --model, never required
verdict: null           # approve, conditional (an item's only) or changes, set by verdict
created_at: <time>
```

The suffix is four random base-36 characters, and the front matter's
`round` is the file name's. Creating a review picks a suffix no file of the
item or mission has, so blind reviews of one round never share a name. Sections:
Summary, then `## Finding <k>: <title>`, numbered without repeats, whose
first line is `Recommendation: fix now | defer | no action`. A finding's
name is its review's file stem and its number, as in `2-m2bn.1`. A finding
carried from an earlier round also has `Was: <finding name>`, naming a
finding of an earlier round, and exactly one of `Now: fixed`,
`Now: withdrawn` or `Now: kept`, or, in a review written before `decide`
was removed, `Decided: defer | no action`. Every finding name a record
gives, in `Was:`, in Responses or in a Decisions entry's `Finding:`, must be
a finding of the item's reviews. Other lines
of a finding are the reviewer's text, and an HTML comment is text.

`review` writes the file's front matter: the round, the commit at the tip
of the item's branch (for a plan review, the checkout's HEAD), the caller
as reviewer, `model: null` and `verdict: null`. Its body is the template: a `## Summary` heading over a
comment saying what to write, then one finding for each fix-now finding
the earlier rounds leave open, numbered from 1, under that finding's
latest name:

```markdown
## Finding 1: <the open finding's title>
Recommendation: fix now
Was: 1-x7qd.1
Response: fixed in 0123abc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. -->
```

The comment goes on to say that a finding kept for later work instead has
its `Recommendation:` set to `defer` or `no action` and a line that says
why. `Response:` is the author's line for that finding in Responses, or
`none in the Report`. For a plan finding the template includes `Response:` when
the planner has answered it under `## Plan responses`. A carried finding
starts kept. The reviewer records what became of it. `verdict` sets the
verdict and, when given `--model`, the model in the front matter.

The template carries nothing a decision settled: such a finding is closed.
`verdict` is refused while a finding of the file has a `Decided:` line, or
carries a finding that a Decisions entry or a `Decided:` line settled. So
no later review reopens what a decision settled, and nothing settles a
finding that way now.

An item's fix-now finding is open until a later round carries it as fixed,
withdrawn or decided, or a Decisions entry naming it has an outcome.
Carried as kept, it moves: the carrying finding is then the open one while
it says `Recommendation: fix now`. Its reviewer may instead keep it at
`defer` or `no action`, when it is right but not for this item; then the
carrying finding needs a line of the reviewer's own, one that is no field
the tool reads and no HTML comment, saying why, or the file does not read.
A carrying finding that says fixed, withdrawn or decided, or kept at defer
or no action, is not itself open. So a fix-now finding is settled without a
fix only by a reviewer: by withdrawing it, or by lowering it.
A review whose verdict is approve while one of its own findings is open is
refused, unless that finding waits on the lead.

#### Findings not built

An open fix-now finding waits on the lead when the implementer's answer to
it is `not built` (`atelier_core::waits_on_lead`). Its answer is its own
line in Responses or, where it has none, a `not built` line on a finding it
carries: the question stands until the implementer answers the carrying
finding otherwise. An older `fixed in` or `rebutted:` line answered a
finding a later round kept, so it is not the carrying finding's answer, as
before. `submit` counts that answer, so a finding still waiting needs no
new line. The next round's brief and template say the finding waits on the
lead and is not the reviewer's to judge again; the carrying finding starts
`Now: kept`, and neither `verdict approve` nor the record check of an
approval counts it as open, while `verdict changes` on it alone is refused.
`merge` refuses while one is open (`Condition::WaitsOnLead`). That refusal
is a rule, and the lead's ruling to merge without the finding is the
reason that passes it, `ATELIER_SKIP="<ruling>" atelier merge` on the
item's branch, which the merge commit keeps. To have it built, the lead
tells the implementer, who answers it `fixed in` and submits. The lead's
`status` lists each such finding apart from what is merely disputed, and
`show <mission>` and `list --disputed` list it with the disputes. Nothing
checks that whoever passes the rule is the lead: the skill says the
implementer passes no rule on its own judgment. (The Bun build does check
it, `mayRule` in `ts/packages/core/src/override.ts`.)

A finding is deferred when its recommendation is defer, a carrying
finding's included, or a decision deferred it, by a `Decided: defer` line or
by a Decisions entry naming it with `Outcome: defer`, unless a later round carries it: then the carrying
finding is the one that stands (`atelier_core::is_deferred`). A deferred
finding is unsettled until its text gains
`Taken: <item> by <thread>`, written by `new --from`, or
`Dropped by <thread>: <reason>`, written by `drop`; `<item>` is an item
ID, and a finding with both lines is refused. The tool writes the line
right after the finding's `Recommendation:` line, which is outside any
fence, so it is read whatever else the finding holds. Across items a
finding is named `<item>/<finding>`, as in `atelier-06jc/2-m2bn.1`: `list
--deferred` prints that name, and `new --from` and `drop` take it. Only a
finding of a done item can be settled, and a settled one is refused. The
settlement is written in the checkout on any merging Atelier branch and reaches
the base with its merge. Two branches that settle one finding differently conflict
when the second merges, and Git reports it. These are the only writes to a
review after its verdict, and the only writes to a done item.

`new "<title>" --from <finding>` writes an open item whose Goal names the
finding and its review file and quotes the finding, heading and text, and
the `Taken:` line, in one run: it validates both first, writes the item and
then the review, and removes the item again if the review cannot be
written. `drop <finding> --reason "<why>"` needs a reason on one line.
A review file is written whole or not at all: into a file beside it, which
then replaces it. `show` on a done item prints each finding's settlement,
the base's or one the checkout holds, committed or not.

`caused_by` is checked for form only. The item that caused a bug may have
left the tree at the cutover, and then its ID or the commit is still worth
recording.

### `atelier.ts`

A repository's policy is one file at its root, outside `.atelier/`, and it is
code. [Configuration](product.md#configuration) gives its fields and what each
does, and `ts/packages/core/src/define.ts` their types. The rules a later
change keeps:

- **One reader.** `projectAtBase` in `ts/packages/core/src/project.ts` gives
  every command, both hooks, `merge` and `atelier-server` the project at the
  base's tip. No source reads a second policy file, and nothing falls back to
  one.
- **Git names the commit before anything runs** (`resolveBase` in
  `core/src/base.ts`): the default branch of `origin`, or of the remote the
  clone's setting `atelier.forge` names, else the clone's `atelier.base`. The
  base and forge remote the file then declares must agree with that, or every
  command refuses and names both.
- **A clone runs it only once it is trusted** (`core/src/trust.ts`), and in a
  child process with ten seconds to answer. The child confines nothing.
- **It is valid or there is no project.** A file that throws, hangs, imports a
  package or exports another shape is a refusal that names the file and the
  commit. An unknown field is refused by name.
- **It imports nothing from `.atelier/`**, whose files merge without a code
  review.

`branchPrefix`, when set, is put before every branch the convention names:
with `x/`, `x/<item-id>`, `x/<mission-id>` and `x/backlog/<slug>`. `slug` is
lowercase letters, digits and single inner hyphens. `merge` always makes a
merge commit, so there is no merge strategy to set. `provider` has one value,
`github`.

Until atelier-mob2 the policy was in `.atelier/config.toml`,
`.atelier/workflow.toml` and an `atelier-component.toml` for each component,
and the decisions below that are dated before 2026-12-30 name those files.
`scripts/cutover/convert_policy.ts` writes an `atelier.ts` from the first and
the last of them, for a repository that has not moved
([how](upgrade.md#one-atelierts-in-place-of-the-toml-files)).

### IDs

Missions and items keep the old tool's form, `<slug>-<4 characters>`. `show`
accepts either kind.

## Status

Status is a stored field. One table in `atelier-core` (`actions::TABLE`) lists
every action: the command, the role that may run it, the statuses it may run
from, the status it sets, and its conditions. Each command and the `status`
view read that table, so what `status` says a thing needs is what the command
will check.

| Action | Role | From | To | Conditions |
| --- | --- | --- | --- | --- |
| `start` | Implementer | `open` | `building` | the item's record is on the base, so an item of a proposed plan waits for the plan to merge; blockers done; its mission, if any, is not dropped; no branch `<id>` exists, local or on the remote; where a remote is configured, the base fetched then, and again after the push, has the item neither done nor dropped; a detached HEAD holds no commit that switching away would orphan |
| `start`, taking over | Implementer | `building`, `in_review`, `changes_requested`, `approved` | unchanged | branch `<id>` exists, local or on the remote; its mission, if any, is not dropped; the base and detached HEAD conditions of `start` |
| `start --new` | Implementer | none | `building` | none; the item is created on its new branch |
| `start --mission` | Planner | none | `open` | none; the mission is created on its new branch, which `start` pushes where a remote is configured; atelier-2vdq adds the caller to `planners` |
| `start --backlog` | Any | none | none | no branch `backlog/<slug>` exists, local or on the remote; the remote can be reached |
| `submit` | Implementer | `building`, `changes_requested`, `approved` | `in_review` | where a remote is configured, the base fetched then has the item neither done nor dropped; Ready for review ticked; Report written; each open fix-now finding has a line in Responses, and no line there is malformed. After its commit, where a forge is configured, it pushes the branch and opens its pull request; a failure of either is a warning, and `merge` does it |
| `submit` (mission) | Planner | proposed | unchanged | in a checkout on the mission's branch; no record the branch changes is uncommitted; then it pushes the branch and opens its pull request where a forge is configured. From atelier-2vdq: the mission is not dropped, and a caller not in `planners` is added to it, in a commit of `mission.md` alone, and takes the plan over |
| `submit` (backlog) | Any | none | none | in a checkout on the backlog branch; no record the branch changes is uncommitted; then it pushes the branch and opens its pull request where a forge is configured. Not an implementer's action on an item. From atelier-2vdq: where the branch changes an agreed mission's plan, a caller not in that mission's `planners` is added to it the same way, and opens the next plan round |
| `review` | Reviewer | `in_review` | unchanged | the caller is not in the item's `implementers` |
| `verdict changes` | Reviewer | `in_review` | `changes_requested` | the file validates; no line in Responses is malformed; it has an open fix-now finding; no finding of it has a `Decided:` line or carries a finding a decision settled |
| `verdict approve` | Reviewer | `in_review` | `approved` | the file validates; no line in Responses is malformed; no fix-now finding of the item is open, the file's or one it does not carry; no finding of it has a `Decided:` line or carries a finding a decision settled |
| `verdict conditional` | Reviewer | `in_review` | `approved` | the file validates; no line in Responses is malformed; it has an open fix-now finding, and carries each fix-now finding an earlier round left open; no finding of it has a `Decided:` line or carries a finding a decision settled. Its open fix-now findings become the approval's conditions. Refused on a plan review, in the command and in `check` |
| `review` of a plan | Reviewer | proposed, or `open` with its plan changed on the backlog branch the checkout is on | unchanged | the caller is not in the mission's `planners` |
| `verdict changes` on a plan review | Reviewer | as `review` of a plan | unchanged | the file validates; it has an open fix-now finding; no finding has a `Decided:` line |
| `verdict approve` on a plan review | Reviewer | as `review` of a plan | unchanged | the file validates; no fix-now finding is open among the file's own and those of earlier rounds; no finding has a `Decided:` line |
| `merge` | Implementer (or mission lead) | `approved` | `done`, read from the merge | a review of the latest round approves it, with `approve` or `conditional`; the Goal, Ready for review and Scope are as at the commit it reviewed, and every Ready for review line is ticked; each condition of a conditional approval is fixed in a later commit, and none is rebutted or waits on the lead; no line in Responses is malformed; nothing uncommitted in tracked files, the item's directory or a newly filed item's record; the item and its mission are not dropped |
| `merge --trivial` | Implementer | `building` | `done`, read from the merge | Ready for review ticked; Report written; no review file; no line in Responses is malformed; nothing uncommitted in tracked files, the item's directory or a newly filed item's record; the item and its mission are not dropped |
| `merge` (mission) | Planner | proposed | agreed | Two distinct non-planners have completed round 1 with `approve` or `changes`, and every round-1 fix-now finding has a committed answer. The mission is still open, only records changed and the checkout is clean. |
| `merge` (backlog) | Any | none | none | A clean records branch passes `atelier check` on the merged tree. Each new mission needs the proposal gate. Each amendment needs one independent verdict reviewing the amendment and answers to its fix-now findings. Deleting `mission.md` is refused. |
| `close` (item) | Any | `open` | `done` | a result text; no branch `<id>` exists |
| `close` (mission) | Lead or planner | `open`, on the base | `done` | every item done or dropped; Result written |
| `drop` | Planner | an item's `open` and started statuses; a mission's `open`, or the old `draft` | `dropped` | a reason, on one line; for an item, a merging Atelier branch including its own started branch; not an item already merged |
| `new --from`, `drop` on a finding | Any thread on a merging Atelier branch | `done`, the finding's item | unchanged | a review of the item has the finding; it is deferred; it is not settled |
| `lead` | Lead | an `open` mission, on the base | unchanged | none |

`ready` is no action, on an item or a mission. The command is hidden from
help, and it is refused, whatever it is given, saying nothing here waits for
a go-ahead.

Each action's record change belongs on one kind of branch, and either the
command commits it or the agent does with Git. Four workflow commands act
on Git: `start`, `submit`, `merge` and `publish`. The standalone record
writers leave the agent to make the commit.

| Action | Branch its record change belongs on | Committed by |
| --- | --- | --- |
| `start`, `start --new`, a take-over | The item's branch, which `start` makes or switches to | The command: one commit holding the item's record, which is the claim, then a push where a remote is configured |
| `start --mission` | The mission's branch, which it makes | The command, then a push where a remote is configured |
| `start --backlog` | The backlog branch, which it makes | Nothing to commit; the command pushes the branch where a remote is configured |
| `new`, `new --from`, `set` (item), `close` (open item), `drop` (item or finding) | Any merging Atelier branch. This includes a started item's branch, a non-dropped mission's branch and a backlog branch. Any thread may write there | The agent |
| `submit` | The item's branch | The command: the item's directory, with `in_review` |
| `respond` | The item's branch for its own finding, the mission's or a backlog branch for a plan finding | The agent, or `submit` with the item's directory |
| `publish` | A private backlog branch for a one-shot command, or the existing backlog branch for a batch | The command commits the records and calls the normal merge path |
| `submit` (mission, backlog) | The branch it is on | The command commits whitespace normalization and adds a planner taking the plan over; it refuses while a record change is uncommitted, and pushes |
| `review`, `verdict` (item) | The item's branch, in the implementer's checkout | The agent: the reviewer commits the review file and `item.md` |
| `review`, `verdict` (plan) | The mission's branch, or the backlog branch that amends an agreed plan | The agent: the reviewer commits the review file and pushes it to that branch |
| `merge`, `merge --trivial` | Merges the item's branch into the base | The forge's merge of the pull request, or, without a forge, the command's merge commit. `--trivial` first commits `trivial` on the branch |
| `merge` (mission, backlog) | Merges the branch into the base | As for an item |
| `close`, `drop`, `set` (agreed mission) | A backlog branch | The agent |
| `drop` of a proposed mission | The mission's branch | The agent, who pushes it and closes its pull request |
| `lead` | A backlog branch | The agent |

Which branch a change belongs on is the command's to check, not the
hook's: pre-commit takes a valid new item's record on every branch but the
base.

A status written by an action the agent commits is checked when it is
committed: the pre-commit hook refuses a status change the table does not
list, and refuses any record change committed on the base.

How the table is built:

- A row joins the table with its command. The table holds the rows of
  `start`, `start --new`, `start --mission`, `start
  --backlog`, `start` taking over, `submit` on each kind of branch,
  `review`, the three item verdicts, `merge` on each kind of
  branch and with `--trivial`, `lead`, `drop` (one row, for an item and a
  mission), `close` on an item and on a mission, `review` and both
  verdicts on a plan review, and settling a finding (`Action::Settle`), whose finding's
  conditions `actions::check_settle` checks after the row's. A mission's row is checked with `actions::check_mission`, from
  the mission's status and, for `close`, the status of each item that names
  it, each found as `Located::record` finds it, and its Result; for a
  verdict, from the caller's plan review. A mission's statuses are not an item's: `actions::ON_MISSION` gives
  each of its actions its From and To as a `MissionStatus`, so its old
  `draft` never reads as an item's `open`, and the pre-commit hook judges
  each record by its own kind (`changes`, `changes_mission`). A mission's From is its stored
  status, or proposed, which is `open` read from a branch that has not
  merged; `open` in a row means `open` on the base. `start --new` and
  `start --mission` run from no status, since each creates its record, and
  take the status they set from their rows. The rows of a backlog branch
  have no record to take a status from. `close` on an item and on a mission needs no role, like a planner's
  action.
- `PlanChange::standing` selects the required review round for each
  proposal or amendment. A lone round-1 verdict on a proposal leaves the
  second blind slot open at the original commit. Once enough independent
  verdicts count, a later `review` may open the next round or continue an
  unfinished one. Its template carries earlier findings and any planner
  answers. Its verdict can neither discharge an unanswered required finding
  nor reopen one the planner already answered.
- A round of an item is the latest round of its reviews until one of them
  has a verdict, which ends it; then it is the next round, which has no file
  until `review` creates one. The round's file is the caller's when it holds
  one of the latest round's, else the first by name. The caller is the
  round's reviewer while the item is in review and it holds that file.
- `actions::check` refuses a caller that holds one role on the item and runs
  another role's action, with one line naming its role and that role's
  commands. `review` is the exception: an implementer, current or past, is
  refused by its condition and shown the brief. Then `check` refuses an
  action whose From does not hold the item's status, then one that needs a role
  the caller does not hold, then one with an unmet condition, and otherwise
  gives the status to set. An action that binds a role (`start`, `review`)
  needs nothing held;
  `submit` needs the caller to be the item's last implementer, `merge`
  needs the caller to be the item's last implementer or its mission's lead,
  and a verdict needs it to be the round's reviewer. No
  thread holds the planner's role on an item, so a planner's action on one
  (`close`, `drop`) needs nothing held and is never refused for a role the caller
  holds. On a mission, `submit` and `merge` need the caller to be in
  `planners`, which `submit` adds it to, and `review` of the plan needs it
  not to be.
- `actions::next` names the action the caller would run next: `start` on an open
  item; as its holder, `submit` from building or changes requested, `merge`
  from approved, or `submit` again when a condition was rebutted, the
  approved requirements changed or a Ready for review line is unticked, and nothing
  while it is in review; as its mission's lead,
  `merge` from approved; as the round's
  reviewer, `verdict changes` while its file holds an open fix-now finding,
  with `verdict conditional` offered beside it, else `verdict approve`; as anyone else, `review` when it is in review and
  they never implemented it, else nothing when they reviewed it before
  (their review is done, and taking the item would put them on both sides),
  else the take-over. `status` prints that action's
  unmet conditions from `actions::unmet`, the function `check` calls, and ends
  with its command.
- `start` takes the take-over row when the item's status is a started one,
  and the plain row otherwise, so a done or dropped item is refused by
  that row's From.
- `start`'s condition that the base's record is not dropped needs no check of
  its own: the base's dropped record is the item's status (below), and
  `start` does not run from `dropped`. A blocker counts as done only when its
  status, found the same way, is `done`; a blocker that names no item is
  unmet. The mission's condition is met unless its record, found the same
  way, says `dropped`; a mission no record names is unmet.
- The checklist is complete when every box under the current or legacy heading
  is ticked. Fenced code is ignored. The Report is written when
  `## Report` holds a line that is neither blank nor a heading; a fenced
  transcript counts.

Two facts are checked live and never stored:

- **The approval's requirements hold.** The item's Goal, Ready for review and
  Scope at the committed head match those at the commit the approving round
  reviewed, and every Ready for review line is ticked; a skip at `submit` does not
  carry to `merge`. The merged tree must also meet the approved requirements.
  A trivial merge checks the boxes there too. Code, `atelier.ts`, the item's Report and Responses,
  another item's record and a merge of the base may all change after the
  approval without a new review, since CI and the merge checks judge the
  head and `merge` and `show` list what changed (below). Where the approval
  is conditional, each condition is read from the review file as the commit
  that first recorded `verdict: conditional` holds it, so a later edit of
  the file removes none, and each needs one answer `fixed in <hash>` naming
  a commit in the head's history strictly after that verdict commit; citing
  the verdict commit, a ref name or a commit off the branch leaves it open.
  A changed requirement, an unticked line or a rebutted condition sends the
  holder to `submit`; a condition answered `not built` waits on the lead.
  `atelier-core`'s `Repo::checkout` gathers this from the committed head, as
  `actions::Checkout`, with what the checkout has not committed;
  `actions::unmet` applies it, and `status` reads it the same way, so it
  lists what `merge` will check. Without a checkout the same rules run from
  the record alone, trusting a `fixed in` hash, and core's `annotate`
  replaces them with the Git-checked ones read at the tip the record came
  from, so `show`, mission views and the server agree with `merge`.
- **The merge checks pass.** The commands Merge step 7 selects, on the
  merged tree, and CI where the forge names a workflow. A CI run counts when it ran on
  the head, or on an earlier commit of the branch from which the head
  differs only under `.atelier/items/` and `.atelier/missions/`. Filing
  another item after the run counts too. Changing `atelier.ts`
  or other code requires fresh CI. The latest finished run that
  counts decides; a cancelled run has not finished. `merge` runs or reads
  them; `status` lists the ones `merge` will run, chosen as `merge` chooses
  them (`Catalog::merging`), and runs none and looks up no CI.

What changed on an item's branch since its approval holds nothing, but is
shown for a look after the merge (atelier-t7ry): by `merge` before it
merges, by `show`, and by the Rust Desk through `ItemView::post_approval`. The
baseline is the approving review's commit merged, in a virtual merge, with
the base revision the branch has incorporated, so a clean `git merge` of the
base shows nothing, even where the base changed another hunk of a file the
item touched. The item's own directory is left out. Paths where that virtual
merge conflicts are named apart, and independent edits are still listed.
For a landed item the comparison is anchored at the landing merge that first
added the approving review file, using its two parents, so a later base
commit is never shown as the item's. Where the history needed is missing,
the summary says it could not compare, and why.

Of the rules in the product specification's Review section, the binary
enforces four, through the action table: an author never reviews its own
item; `verdict approve` is refused while a fix-now finding is open, except
one that waits on the lead, which `merge` holds instead; a conditional
approval is an item's alone, and `merge` holds it until each condition is
fixed in a commit after the verdict; and
only a reviewer settles a fix-now finding without a fix, by withdrawing it
or keeping it at a lower recommendation with its reason, and what a
decision settled before `decide` was removed is not reopened. Two it does
not enforce, and leaves to the skill: that a rebuttal goes to a fresh
reviewer, and that it gets one try. `status` shows the second: an open
finding whose rebuttal a reviewer kept says the rebuttal has had its one
try, and the implementer is shown the round. Nothing stops one thread
reviewing every round.

An item whose round 3 or later asked
for changes (`actions::ROUND_CAP`, `Entry::capped`) is the lead's to rule
on: the implementer's `status` gives the rulings in place of `Then: atelier
submit`, and so does the lead's, on the branch and away from it. It is
guidance alone, since the lead may rule to fix and then `submit` opens the
next round. For plans, round 1 stays open for its second blind reviewer at
the original snapshot. A counted verdict is `approve` or `changes` on a
known ancestor containing the mission. Each holder must be distinct and
no reviewer in the file may have planned the mission. Once both verdicts count,
the planner can commit
answers and merge, or submit for another look. Plan edits and later
verdicts do not reset eligibility. Amendment reviews must cover a commit
containing the amendment. Reviews already on the base cannot satisfy it.

A disagreement is found, not enforced (`atelier_core::disputes`). Each
finding whose line in Responses is `rebutted` is one, with what each review
of a later round that carries it, and has a verdict, made of it: kept,
withdrawn, fixed, kept at defer or no action, or, in an old review, decided;
with none, it is not yet reviewed. So is each round of a mission's plan
review in which one reviewer approved and another asked for changes, read
from the missions on the base. `list --disputed` lists them across every
item, open or done, read as `status` reads it, and leaves out a dropped
item's; `--mission <id>` narrows it to one mission's items and plan. `show
<mission>` lists the mission's under Disputed, and a lead's `status` under
each mission it leads. Declined plan findings are also listed with the
planner's reasons. A split plan round is informational. A finding
not built is listed with them, and is the one `merge` holds. The review brief carries no merge check results, since nothing
records them. Where the base's config names a forge it names the branch's
open pull request, where CI's result can be read, looked up with the code
`submit` and `merge` use and bounded as `merge`'s question under its lock
is; when the forge has none or does not answer, the brief says so in one
line and `review` goes on.

Round 1's brief asks the reviewer to review the whole change. From round 2
on, the brief says what the round is for (atelier-d73k): how many rounds
have reviewed the whole change before it, and that this round checks the
earlier findings and what changed since the last round's review, with that
diff first and the whole change's diff after it. It says a new finding in
code that did not change since then blocks only if the work would come out
wrong without it, and is otherwise recorded as `defer`. The whole change's
diff is always given, so nothing in the change is kept from a later
reviewer. Since atelier-qut2 a later round does not review the whole change
again: it reads the commits since the last round and runs what proves
them, and leaves the change's size, and the Ready for review lines and Report
claims those commits did not touch, as the earlier rounds judged them.
Every round's brief, for an item of a mission, prints that mission's
Outcome and says a Ready for review line asking for more than it needs is a
`Shrink:` finding against the item; from round 2 on, a line the new
commits add or change.

The diff since the last round is given only where it can be read
(atelier-h6ij). Where that round's commit is missing or not an ancestor of
the commit under review, as after a rebase, the brief says so and asks for
a review of the whole change. Where the base was merged in between, as when
the merge base of the commit under review is not in the last round's
history, it names only the paths that differ and that the branch changes
against the base at either commit (`git::changed_on_branch`): `git diff
<base>...<prev>` union `git diff <base>...<commit>`, so an edit taken back
since stays in it.

A plan's later round works the same way (`plan::plan_delta`). Its last
round is the latest completed one before it; where that round's reviews
name more than one commit, or one not in the history, the brief is round
1's. Otherwise the brief opens with the diff of the plan's own paths, or
says the plan is unchanged, never a diff with no paths, and asks the
reviewer to judge that and the carried findings, and to block on an
unchanged part only for a serious defect missed. Every round's brief says
what a plan review is for (what the mission will make true, whether its
criteria can be checked, and whether its items, order and what is out reach
the Outcome), that a finding about a mechanism or an unstated case is
`defer` and names its item unless the plan cannot reach its Outcome without
it. Later briefs carry the planner's answers and give reviewers the same
standard of judgment. The paths are the
mission's directory but its reviews, `notes.md`, `architecture.md` and
`decisions.md`, and its items' but
their reviews, for an item of the mission at either commit. Once the
mission is agreed, an item's paths count only where the amendment changes
them by the same union, which leaves out the Reports and reviews the base
merged between rounds. `plan_changed_at`, which the server reads, keeps both
and is not used for this.

## Threads and roles

A thread's identity is `T3CODE_THREAD_ID` when it is set, else the harness's
session ID (`CLAUDE_CODE_SESSION_ID`, `CODEX_SESSION_ID`,
`GROK_SESSION_ID`), else `human`. When `CODEX_THREAD_ID` and
`CODEX_SESSION_ID` are both set and differ, the caller is a Codex subagent,
and its identity is that one, then `/`, then its `CODEX_THREAD_ID`. A
variable set to an empty value counts as unset. Nothing splits an identity
on `/` or reads it as a path; it is compared whole.

A Claude Code subagent is not a new thread. Observed on 2026-11-10
(atelier-67nn): a Claude Code subagent started with its `Agent` tool runs with
its parent's `CLAUDE_CODE_SESSION_ID`, and under T3 Code with its parent's
`T3CODE_THREAD_ID`. Atelier sees it as its parent, and refuses it as the
reviewer of its parent's item. A Codex subagent is one. Measured on
2026-11-11 with Codex 0.167 `codex exec` inside a T3 thread: the root has
`CODEX_THREAD_ID` equal to `CODEX_SESSION_ID`, and its `spawn_agent` child
has the same `CODEX_SESSION_ID` and inherited `T3CODE_THREAD_ID` and a
`CODEX_THREAD_ID` of its own, so it may review its parent's item
and not run its parent's `submit` or `merge`. A thread the harness starts
as a thread, such as T3 Code's `delegate_task`, has an identity of its own
under any harness. The `implementation` and `lead` procedures say which
subagents may be used, to start one with fresh context, not as a fork, and
that starting it is the reader's own job. (The Rust tool's `submit` printed
this itself; the Bun build prints the task alone.) Told less, a Codex thread waited for its user's word
(atelier-t747), and a Claude Code thread started as a T3 Code child stopped
for its lead (the first real item under the new tool, mission atelier-qr5s).

That rule is the command's. A program that links `atelier-core`, as the
Rust Desk did, names the caller itself when it opens a repository (`Repo::open`),
and that name is the identity the records get: an action it makes for
`ada` records `ada`, where the command run by a person with
no harness variable set is `human`. A name the records
cannot write and read back as it is, one with a line break or a `: `, is
refused when the repository is opened, before anything is written.

Entry commands store the identity in the record: `start` appends it to the
item's `implementers`, `review` to the review file's `reviewers`, `start
--mission` and a planner's take-over to the mission's `planners`, and `lead`
sets the mission's `lead`. The last entry
of a list holds the role now. The earlier entries are why a thread that once
implemented an item can never review it.

There is no local state file. A command works out who is calling by looking
for the caller's identity in the records it can see: the item of the current
branch, an open review of that item, and missions as the reader below finds
them, on the base and on their branches. A thread may
hold several things, and `status` lists each. Where the
base has no `atelier.ts`, every command that needs the project says this is not
an Atelier repository there. On a branch named
for an item, `status` speaks to the item's holder as its implementer, to a
thread that reviewed an earlier round as done with it, and to anyone else as
a visitor, naming the holder. On a mission's branch it speaks to a planner
as planner, with what the plan still needs to merge, and to anyone else as
a possible reviewer of the plan. A visitor is offered the take-over, and a
reviewer whose review is done is told to stop; the lead of the item's
mission is told so and offered no take-over. Anywhere else it prints, in this
order, what waits on the caller first and the backlog last
(`output::overview`): where each plan the checked-out records branch changes
stands in review; the started items the caller holds, then the way to the
first, `start <id>` or, in the base's checkout, the checkout that has its
branch; the record changes the checkout has not committed and the commits
of its branch not yet pushed, with the Git command for each, a detached
HEAD's unattached commits ([A detached HEAD](#a-detached-head)) and each
drop written but not yet published. A thread that is the `lead` of an agreed
mission is shown next what waits on it in the missions it leads
(`view_output::lead_waits`): each finding not built, which waits on its
ruling, each item at the round cap with the rulings, each response another
thread wrote that does not read, since it may be a finding meant for the
lead, and one handoff that starts a thread for each item that can start
now; or one line saying nothing there waits on it. Then each mission it
leads (`view_output::led`): one line of review pace, one line for each item
not done, giving its status, an open item's priority, an item in review
with no reviewer, its blocker when it has one and how many when more, whether it can start
now, and an approval to be submitted again, one line counting the done ones, and
each rebuttal and split plan round in it, two lines each, as `list
--disputed` gives them. It
leaves out each holder's thread ID, each blocker's status and the
conditions a holder's `status` lists as unmet, which made a lead's `status`
of three missions 17,870 bytes on the Hub, of which a harness showed the
first 2 KB; the line before the missions names `atelier show <item>`,
which has them. Each mission's first line is `You lead mission <id>:`, which
the pi extension reads. A
lead's `status` of a twelve-item mission stays under 2 KB, and of the
Hub's state under 4 KB (`tests/status_size.rs`). The review pace
(`atelier_core::pace`) counts, over the mission's items with a verdict, the
rounds with a verdict and the rounds per item; the time a round took, from
its review's `created_at` to the latest commit that wrote its `verdict:`
line, which one `git log -G` over the items' review directories finds, at
the median and the longest; and the findings of rounds after the first that
carry no `Was:`, with how many are fix-now. Last comes the backlog, under
a heading when the caller holds an item or leads a mission, and without the
items of the missions it leads, which it was just shown: the open items
`start` would accept now (`Entry::startable`, as `list --startable` reads
it), the 10 most urgent by priority and then ID, or 3 for a caller holding
or leading something, and a line with how many more
(`output::STARTABLE_SHOWN`, since the session-start hook prints it); one
line counting the other open items by what stops them (a blocker not done,
a mission dropped, a branch of their name) that names `list`; the started
items others hold, with each holder; the missions in progress the caller
does not lead; the items labelled `needs-human` that nobody has started,
as waiting on a human; the items dropped on the base while started and
those dropped on their branch whose drop has not reached the base, each
with its reason, which may be any thread's; and the line on branches and
worktrees that piled up
([After the merge](#after-the-merge)). Holding nothing and leading nothing,
it ends with `start` on an item that can start, or says no open item can
start now and names no `start`; a lead holding nothing is pointed at no
item itself. On an item's branch it prints that item alone, so what waits
on the caller is all it prints. Wherever it runs it lists the record changes
the checkout has not committed and the commits of its branch not yet
pushed, and each drop written but not yet published. On the item's branch it says a dropped item
was dropped and why, as does the refusal of any action on it, and it
speaks to the round's reviewer as reviewer, naming its file, tells
the implementer of an item in review which thread holds the round's review,
or that none does yet, and tells the implementer of a building item whose
Goal or Ready for review lines are empty, as after `start --new`, to write them
first. That line is orientation, not a condition of `submit`. An open
finding whose rebuttal a reviewer kept says that a rebuttal has had its one
try, so the exits left are a fix or the mission's lead. At the round cap it
gives the lead's rulings in place of the submit, and on a branch that
proposes or changes a plan it gives where that plan's review stands,
including missing reviews or answers. An approved item says
since when, in the implementer's and the lead's `status` and in `show`:
the time of the commit on its branch that set the approving review's
verdict, which `git log -S` finds; nothing stores it. Away from the item's
branch, the implementer's list of what it holds gives the same: since when
an approved one is approved, and the round of one in review or with changes
requested.

Harness hooks give orientation at session start. `atelier setup claude`
writes Claude Code's project hooks into `.claude/settings.json`: a
SessionStart hook runs `atelier status`, whose output Claude Code adds to
the session, and a Stop hook runs `atelier check` at the end of each turn,
which also reports record changes not yet committed. The Stop hook's
command is `atelier check || exit 1`, since a Stop hook that exits 2 makes
Claude Code go on and run it again. `atelier setup codex` writes Codex's
into `.codex/hooks.json`, which Codex 0.167 reads for a project in the same
form: a SessionStart hook runs `atelier status`, whose output Codex adds as
developer context. Codex runs a project's hooks only once the project is
trusted and the user has trusted the hook in its `/hooks` list, and
`setup codex` says so. Each command merges its hooks into the file the
repository has, keeping every other hook there and replacing only those
marked `# atelier-managed:<event>`, the old tool's marker, so that either
tool's `setup` replaces the other's; run again, it changes nothing. A file
that is not valid JSON, or whose hooks are not in the harness's form, is
refused with nothing changed. The merging was copied from the old `setup
claude`. Where no harness hook runs, a project's `AGENTS.md` says to run
`atelier status` first, and the post-checkout Git hook prints it on every
branch switch.

## Where records are read and written

The base is written only by merges. A record changes in the checkout of a
branch, and the action table above says which kind of branch each change
belongs on and who commits it. This section says how a record is found when
the base and several branches hold copies of it, and where each command
reads and writes.

### Finding a record across branches

- **The refs read.** The base's tip is the remote-tracking ref of the base
  (`refs/remotes/<remote>/<base_branch>`) where a forge is configured and
  that ref exists, since the forge makes every merge, so a merge whose
  catch-up could not move the local base, behind or diverged, counts.
  Where the local base is strictly ahead of it, or with no forge, it is
  the local base (`refs/heads/<base_branch>`). A planning reader and `list --deferred`
  read a started copy in the checkout as done, as the base's, unless the
  checkout is that item's own branch and it is not merged. A local base that holds commits
  the remote's does not is reported by `status`, since no merge made them.
  The branches read are every local branch, and every remote-tracking branch
  of the forge's remote, whose name less the configured prefix is an item
  ID, a mission ID (the slug, a hyphen and four characters) or
  `backlog/<slug>`. A branch whose tip is in the history of the base's tip
  is merged and is not read: its records are on the base. Every record is
  read at a commit, through the commit reader, except in the checkout a
  command runs in, whose files are read as they stand so that uncommitted
  edits count.
- **Which copy wins** (`Located::record`), in order:
  1. The base's copy when it is final: an item that is `done` or `dropped`,
     or in a started status, which on the base means its branch has merged
     and reads as `done` (see [Merge](#merge)); a mission that is `done` or
     `dropped`.
  2. Else the copy on the record's own branch, the one named for its ID,
     while that branch is unmerged. Where both the local branch and its
     remote-tracking branch exist, the tip that contains the other is read.
     Where they have diverged, a `dropped` on either wins, and otherwise the
     local tip is read, and `status` and `show` say the two have diverged.
  3. Else the base's copy.
  4. A record the base does not hold and that has no branch of its own, such
     as an item just filed, on whatever branch, or an item of a proposed plan, is
     read from the unmerged branch that adds it, and is proposed. Where
     several do, the first by branch name is read and `show` names the
     others.

  A copy on any other unmerged branch, such as a backlog branch that drops
  an open item, is a proposed change, not the record. It takes effect when
  that branch merges. `show` names each unmerged branch that changes the
  record, and `list` shows the change under what is proposed.
- **What a reader is told.** The reader gives each record the ref it was read
  from: the base, a local branch, or `<remote>/<branch>`. `show` prints it
  under the title, and for a remote-tracking ref how long ago the remote was
  fetched, from the modification time of the clone's `FETCH_HEAD`, or that
  it was never fetched. `list` prints one line at its top naming the remote
  and the age of the last fetch, and gives each proposed entry, and each
  started item read from a remote-tracking branch, with its branch. `status`
  lists a started item held in another clone, with the thread its branch's
  record names.
- **Reading is cheap enough or it gets a cache.** One `git for-each-ref`
  lists the refs, one `git rev-list` question per ref says whether it is
  merged, and the clone's one `git cat-file --batch` process reads every
  record. atelier-dciw measures `list` with 200 named remote branches; a
  cache on disk is added only if that misses two seconds.
- **No command fetches**, with three exceptions, each one ref: `start <id>`
  and `submit` on an item fetch the base, to judge the item by it as it is
  now; `merge` fetches the base after the forge has merged; and `start`
  fetches the branch whose claim it lost, to name the holder. A fetch of
  the base leaves `FETCH_HEAD` as it was, since that file's time is what
  readers show as the last fetch of everything. One that fails because
  another fetch in the clone moved the ref first counts where the ref holds
  the remote's tip. Fetching is otherwise the agent's, or `atelier-server`'s
  on its timer.

### The base's own checkout

The checkout that has the base branch out is where a person or a thread
reads; nothing is written there.

- Standalone record writers refuse in it and write nothing. A one-shot
  `publish` works in its own checkout. For other edits, use `start
  --backlog <slug>`, `start --mission "<title>"` or `start <id>`. Written
  there, the files could be committed nowhere, since the pre-commit hook
  refuses a record change on the base; they would show in every thread's
  `status`, and `merge` without a forge would refuse to move a base checkout
  holding them. Refusing before writing costs one command; the agent's
  recovery from the other costs several.
- `start` run there makes and claims the branch without switching the
  checkout, and prints the `git worktree add` that gives the branch a
  checkout of its own, beside the repository, for the agent to run.
  Switching the base's checkout has cost us a working tree before. `start`
  does not make the worktree itself: the tool would then own a path and its
  removal, which the harness already owns (T3 Code makes a worktree per
  thread).
- `status`, `show`, `list`, `log` and `check` run there as anywhere. Since
  `start` switches nothing there, `status` sends a thread holding a started
  item to the checkout that has its branch (`git::checkout_of`), or prints
  the `git worktree add` that makes one, after a `git worktree prune` where
  the one listed is gone. Naming `start` there made agents that follow
  `Then:` lines loop. Elsewhere it still names `start <id>`. To a thread
  holding nothing `status` names no item as the next command, in any
  checkout: a delegated thread took the top item it listed for its task, or
  would have, in another repository.

### A detached HEAD

A detached HEAD is where `merge` leaves a checkout and where a reviewer
reads a commit. A commit made there is on no branch.

- `new`, `set`, `drop`, `close`, `lead` and settling a finding
  refuse there and write nothing, naming `start --backlog <slug>` and
  `start <id>`. That is a rule. `review` and `verdict` run there, since it
  is a reviewer's checkout; they refuse only the base's checkout and, as
  before, another item's.
- A commit of it is unattached when no ref under `refs/heads`,
  `refs/remotes` or `refs/tags` holds HEAD. Other refs do not count: T3
  Code's checkpoints under `refs/t3/` would hide every such commit, and
  keep none where Atelier or a push finds it. `status` lists the commits,
  and every `start` refuses, before it writes, to switch away from them.
  That is a rule too.

### Where each command writes

- **A writing command writes the checkout it runs in.** It reads the
  checkout's records and finds the rest as above, validates what it writes
  against every record it can see, and writes nothing when one of them has a
  problem; the pre-commit hook validates them again as they are committed.
  It prints the paths it wrote and ends with a `Then:` line giving the Git
  command that commits those paths alone. Run on a branch of a kind the action
  table does not give for its change, such as `lead` on an item's branch, it
  says which kind the change belongs on; that is a rule, and `ATELIER_SKIP`
  passes it. Item updates land with that branch. When a started item has
  an open copy on the base, other branches may edit that copy. A stale
  update to an item since closed or dropped on the base is refused at merge,
  as is a close if another thread has since started the item.
- **`new`** picks an ID that no record has in the checkout, at the base's tip
  or on any branch the reader reads, and that no branch is named for, and
  writes an open item with its section headings and nothing under them; an
  item's priority starts as `medium`. It makes items only; `start
  --mission` makes a mission. The item joins no mission unless `--in`
  names one, and has no implementer. It uses the same placement rule as other item
  updates (`Belongs::ItemUpdate`). Base, detached and unrecognized
  checkouts, finished item branches and dropped plan branches are refused.
- **`set`'s flags.** `set <id>` takes `--title`, `--priority`,
  `--labels a,b`, `--mission <id>`, `--blocked-by a,b` and
  `--caused-by <item or commit>`, at least one. A list flag replaces the
  list, and an empty value clears a list or an optional field. A mission
  takes only `--title` and `--labels`; an item's other flags on a mission are
  refused. For a started item, it patches the working record on its own branch,
  or its open copy on another branch. A branch-only item must be edited
  on the branch that holds it. Done and dropped items are refused. Moving
  an item into or out of a proposed mission belongs on the plan's branch.
- **`drop`.** It writes `dropped` and `Dropped: <reason>` into the record in
  the checkout. An item, started or open, can be dropped on any merging branch.
  An agreed mission is dropped on a backlog branch. A started item
  can be dropped from another merging branch in one step: the base's `dropped` wins over the item's
  unmerged branch (rule 1 above), which is left as it is, and the merge
  closes its pull request. From then its `submit`, `merge` and take-over
  are refused with its reason in every clone that has fetched. In a stale
  clone `start` and `submit` fetch the base and refuse the same way, and a
  `merge` conflicts, since the drop and the branch both changed the
  record's status line, so the forge refuses it. A started item may instead
  be dropped on its own branch, in any checkout of it, by any thread. Once
  that commit is pushed the reader finds it (rule 2 above), with the same
  refusals in every clone that has fetched, and a push from a clone that
  has not is refused by the forge, since that branch is behind; `drop` then
  prints how to carry the base's copy on another merging branch.
  Either way `drop` carries none of the items filed on the branch to the
  base: it names them, since which are still wanted is the dropping
  thread's to judge. Existing items with edits or settled findings get
  path-specific recovery instructions. It names each other item record the
  branch added that the base does not hold, local or as fetched, and each the branch's
  checkout holds uncommitted, with the `git checkout` that brings it over,
  after the commit it needs first where it has none. An item that is only on its branch, as after `start
  --new`, gets its branch's front matter and its Goal, Ready for review and Scope
  written there, under which its Report holds the reason; its reviews, the
  rest of its Report and any Decisions stay on the branch, so nothing on
  the base names a review it lacks. `status` and `list` say a drop has not
  reached the base until it has. A drop of an item already merged is
  refused: one whose branch the base holds, or, with the branch deleted,
  one the base reads done, whatever an older checkout's copy says. A
  proposed mission is dropped on its own branch; `drop` prints
  the push and the `gh pr close` that publish it. Dropping a mission
  changes no item; `start` and a take-over on one of its items, and an
  item's `merge`, are refused once the drop is found, saying the mission
  was dropped. `drop` is the one way to stop a mission: the Desk could stop
  a proposed plan until atelier-ey7h removed that, and `atelier-server` only
  shows a stop.
- **`close`** on an item with a branch is refused, naming `merge` as the way
  it ends. `close` on a mission runs only on an agreed one, and counts its
  items as the reader finds them.
- **`lead`** writes the caller as `lead` of an agreed mission, in the
  checkout it runs in, and commits nothing; it refuses a mission that is
  proposed, done or dropped. A thread that already leads the mission is
  shown it and writes nothing. It reads its items as the reader finds them,
  so what it says can start now is what `start` will start.
- **`list`'s flags.** With none, every item and mission the reader finds that
  is not done or dropped: those on the base under their mission and then
  under their sorted labels, every such mission even with no item, and,
  apart, what is proposed. `--startable` keeps open items whose `start` has no unmet
  condition; `--blocked` items with a blocker that is not done;
  `--needs-human` items with that label; `--proposed` only what is proposed;
  `--mission <id>` that mission's items; `--label <l>` items, and missions,
  with the label; `--mine` items the caller holds as implementer or as the
  round's reviewer, and missions it leads or plans with their items;
  `--done` turns all of this to done and dropped items and missions. Flags
  narrow together; with `--startable`, `--blocked` or `--needs-human` a mission
  is shown only for an item kept under it. `--deferred`, which takes no
  other flag, lists instead each unsettled deferred finding of a done item,
  by its name and title; it reads the items of the checkout it runs in,
  committed or not, as `new --from` and `drop` do, so it lists what they
  would settle there.
- **Starting is one atomic step, and the push is the claim.** `start` writes
  the commit that sets `building` first, with no branch, and then creates
  branch `<id>` pointing at it. Git creates a branch atomically, so a branch
  named for an item always holds its building record, and an interrupted
  `start` leaves no branch. The commit is built on the base's tip through a
  temporary index (`read-tree`, `update-index`, `write-tree`,
  `commit-tree`), so no checkout changes, and the branch is created with
  `git update-ref refs/heads/<branch> <commit> ""`, which fails when the
  branch exists. Where a remote is configured, `start` then pushes the
  branch, without force, before it reports success. A remote that already
  has the branch refuses the push: `start` deletes the local branch it
  made, leaves the checkout as it was, fetches that branch and names the
  thread its record gives. A later `start` in that clone is the take-over,
  from the remote-tracking branch. A remote that cannot be reached refuses
  `start` the same way, and says so. Only after the push does the checkout
  switch to the branch, except in the base's checkout (above). Debug builds
  can be held between the two steps through
  `ATELIER_TEST_HOLD_BEFORE_BRANCH`, which the tests of an interrupted start
  and of two starting threads use. `start --new` and `start --mission`
  start the record they create the same way, in one commit holding only
  it; `start --backlog` makes its branch at the base's tip with no commit.
- **A claim is judged by the base as it is now.** A merged branch is
  deleted and a drop can be on the base alone, so the branch no longer
  stops a stale clone. Where a remote is configured, `start <id>`, fresh or
  a take-over, fetches the base before it reads the item, and refuses when
  it cannot. After its push it fetches again, since a merge can land
  between the two. An item done or dropped by then loses: a fresh claim
  deletes only its local branch, does not switch, and warns of the branch
  it pushed, which rule 1 ignores; a take-over deletes neither branch,
  since they hold the earlier implementer's work, and names it. Neither
  deletes a remote branch, which only `merge` does. When that second fetch
  fails, the claim stands unconfirmed and `start` says to run it again.
  `submit` fetches the base too; when it cannot, it warns and judges by the
  last fetch, since its push would fail as well and `merge` judges again.
- **Taking over** switches the checkout to the branch, creating the local
  branch from the remote-tracking one where only that exists, appends the
  caller to `implementers`, commits `item.md` alone, leaving the status as
  it is, and pushes where a remote is configured. A branch checked out in
  another worktree cannot be switched to; `start` then changes nothing and
  says to run it there. The holder running `start` again only switches.
- **`submit` commits the item's directory** and nothing else in the
  checkout, on an item's branch. On a mission's or a backlog branch it
  commits nothing but a planner taking the plan over, and refuses while a
  record the branch changes is uncommitted, naming the paths.
- **An item's review is written where the implementer works.** `review` runs
  only in the checkout on the item's branch, and refuses anywhere else,
  naming it. It creates the round's file, or appends the caller to its
  `reviewers`. `verdict` writes the verdict into the file and the new status
  into `item.md`. Neither commits: the reviewer commits the review file and
  `item.md` with Git, in one commit, and the pre-commit hook checks the
  status change. The implementer's `merge` pushes it.
- **A plan review is written where its reviewer works.** The reviewer works
  in a checkout of its own at the commit `submit` pushed to the mission's
  branch, or to the backlog branch that amends an agreed mission's plan,
  detached or on that branch. An amendment's rounds continue the mission's
  numbering, and its review files are written under the mission's
  `reviews/` on that branch. `review <mission>` reviews the plan as
  that checkout's HEAD holds it: the brief reads the mission, its documents
  and its items from the commit the review records, and names in one line
  the paths of the plan that the checkout or its index changes from that
  commit, which the review does not cover. A mission no commit holds is
  refused. It creates the round's file under `missions/<id>/reviews/`, or
  appends the caller to its `reviewers`, and `verdict` in a checkout on no
  item's branch writes the verdict of the one plan review there that the
  caller holds without a verdict. Neither commits. The reviewer commits the
  file and pushes it to the branch it reviewed, the mission's branch for a
  new plan and the backlog branch for an amendment, and the brief gives the
  commands for that branch, including a `git pull --rebase` for when the other reviewer
  pushed first. Review files have distinct names, so two reviewers' commits
  never conflict. Blindness comes from the order of the steps: each forms
  its view at the submitted commit before it publishes, and a reviewer who
  goes looking with `show` or a fetch can read the other's pushed verdict,
  which is accepted ([Decisions](#decisions)).
- **A reviewer files as its brief says.** An item's reviewer works in the
  implementer's checkout, so it files there with `new`, before or after its
  verdict, and its brief allows that one write beside the review file. A
  plan's reviewer publishes its verdict first and then files on a backlog
  branch of its own, which `start --backlog` switches its checkout to, so
  that neither the plan under review nor the verdict changes; its brief and
  `verdict` both say so.
- **A refused commit changes nothing.** When `git commit` fails, as when a
  hook refuses it, `start`, the take-over and `submit` put the files they
  wrote and the index under the paths they staged back as they were,
  removing a file no commit held, so the action can be run again.
- **The forge's remote is the one remote.** Where a forge is configured,
  `start`, `submit`, `merge` and `publish` use its `remote`. The reader
  uses that remote's tracking branches. With no forge, nothing is
  pushed and only local refs are read; the claim is the local branch, and
  threads in one clone and its worktrees are coordinated as before.
- Records can be read at any commit, without a checkout, through
  `atelier_core::records::CommitReader`: one `git cat-file --batch` process
  serves every read, and it tells a path the commit lacks, an entry that is
  not a regular file and a failing Git apart. The server reads this way, and
  so does anything that compares a record now with the same record at the
  commit of an earlier action. A program that links `atelier-core`, such as the
  server, opens a `Repo` by path; `atelier-core` reads no environment variable
  to find the directory, the caller or a skip's reason, which its caller
  gives it.

### Portable project link reads

The Bun build's `atelier open` uses core's reusable `resolveProjectLink`
(atelier-8ic9). A destination carries a project key and a Markdown path or
mission ID. The caller supplies an external local JSON binding of key to
canonical checkout root, explicit local branch and document-read grant.
The resolver reloads it for every call. It never discovers sources or
derives permission from origin identity, execution trust or the server's
program summaries.
Duplicate bindings fail for that key alone. An unknown or revoked key
returns the same fixed denial, without target metadata or raw errors.

The selected root must be a checkout root, so a vanished nested checkout
cannot resolve through its parent. The resolver fixes the branch to one
commit, checks tree mode and size before reading a regular blob of at most
1 MiB, then decodes strict UTF-8. No replacement objects, lazy fetch,
textconv, working-tree fallback or project execution participates. A
Markdown hit carries its whole text and optionally the unique ATX heading
line; a mission must parse as a matching v3 mission at that same revision.
The [CLI reference](../ts/README.md#portable-project-links) defines the
grammar and heading subset. A rename requires one source edit per incoming
link; automatic tracking and stable document IDs are left out.

## Merge

`merge` runs in the checkout on the branch it merges, of any of the three
kinds, and tells the kind from the branch's name. What it needs before it
merges is the kind's row of the action table: an item's approval or
`--trivial`, a plan's independent verdicts and answers, or a record-only
change's passing
`atelier check`. The base receives the merge one of two ways. With a forge,
the forge makes the merge commit when it merges the pull request, and
`merge` never pushes the base. Without one, `merge` makes the merge commit
and moves the local base, as before.

In order:

1. With `--trivial "<why>"` on an item: once the action's conditions hold, as
   step 2 reads them, and unless the head already holds that reason, write
   it into the item's `trivial` field and commit `item.md` alone on the
   branch. An uncommitted change to `item.md` refuses this, since it would
   be committed with the reason. The head then differs from the one before only
   inside the item's directory, so a CI run on the earlier commit still
   counts for it.
2. Read everything, without a lock: first the head, which every later step
   is checked against, then the branch's records, and `atelier.ts` from the
   base's tip. Check the action's conditions, as in step 5. Where a forge is
   configured, also refuse a branch that conflicts with the base, since CI
   does not run on a pull request that conflicts.
3. Where a forge is configured: push the branch when the forge's copy of it
   is not the head, since the forge merges the head of the pull request and
   that must be the commit checked here; this is how a reviewer's verdict
   commit, made in the implementer's checkout, reaches the forge. Open the
   pull request when the branch has none. Mission and backlog branches skip the
   configured workflow wait,
   including on the locked recheck. For an item where the forge names a
   CI workflow, wait for CI: ask the forge every 15 seconds, for up to 9
   minutes. A run counts when it ran on the head, or on an earlier commit
   from which the head differs only under the item and mission record
   directories. While no
   run that counts has finished, or the latest finished one failed and a
   newer one is running, keep asking; a question that fails counts as not
   finished, and one still unanswered at the bound is ended. Refuse as soon
   as CI fails; at the bound, stop with exit status 3 and say what the last
   answer said, or, when none came, why the first question failed. The wait
   holds no lock and writes nothing.
4. Take the merge lock, then read everything again, as in step 2. Nothing
   read before the lock is trusted, and a checkout now on another branch
   is refused, so `merge` merges only the branch it waited for.
5. Check the action's conditions from the table, and every gate the branch's
   contents need, whatever its kind. The contents are judged against the
   merge base: code is any changed path outside `.atelier/`,
   `atelier.ts` and what it imports among them; a plan change is a mission added, or a change to
   a mission's plan, compared by section of `mission.md`, by file for its
   other documents but `notes.md`, `architecture.md`, `decisions.md` and its
   reviews, and by item while the
   plan is proposed.
   - **Code** needs an item's approval: on an item's branch, a review of
     the latest round approves it and the approval's requirements and
     conditions hold, as `status` reads them, or `--trivial` was given on a building item with no
     review file; neither the item nor
     its mission is dropped, as the reader finds them. On a mission's or a
     backlog branch, code is refused, naming `start` for an item; it is no
     rule, and `ATELIER_SKIP` does not pass it.
   - **A plan change** is judged per mission. A proposal needs two
     completed round-1 verdicts from distinct non-planners and answers to
     every round-1 fix-now finding. An amendment needs one completed
     independent verdict on the amendment and answers to its fix-now
     findings. `merge` checks each in a mixed branch, rejects deletion of
     `mission.md`, and refuses plan changes on item branches. It prints
     and records the counted verdicts, the number fixed, and each declined
     finding with its reason in the merge message.
   - **Records alone** need nothing more than the checks of step 7.

   On any branch: no tracked
   file has uncommitted changes and no file in a changed record's directory
   is untracked, ignored or not, nor, on an item's branch, a new item's
   record; and no record the branch brings to the base
   sets an item to a started status except the item the branch is named
   for, since a started item on the base reads as done (below). The role is
   told from the checkout, as every command tells it; the rest is judged on
   the branch as the head holds it. Without a forge, where the base is
   checked out, that checkout must have no uncommitted changes either, since
   merging moves it.
6. Build the merged tree with `git merge-tree`; a conflict refuses, naming
   the files. On an item where the forge names a CI workflow, ask once more,
   without
   waiting: a passing run must still count for the head as it now is. A
   question unanswered after a minute is ended, and `merge` stops with exit
   status 3, releasing the lock. Write a merge commit object on the merged
   tree, base tip first and branch tip second, whose message ends with the
   trailer `Atelier-Merge: <branch>`. Nothing points at it yet.
7. Before writing that commit, choose the merge checks with
   `select` ([Components](#components)): the changed paths between the base
   tip and the merged tree, what the merged tree's `atelier.ts` declares
   validated, and the root and component checks the paths select. A diff that
   fails, or a declaration that does not validate, refuses; nothing is ever
   skipped for
   want of an answer. Records are validated on the merged commit, read from
   Git (`records_at`), whatever is selected; on a record-only branch that is
   all. When at least one check is selected, check the commit out once in a
   temporary worktree in the Git directory and run, each with `sh -c` from
   its `cwd`, the root checks in the config's order, then for each component
   by name its `setup` commands and its checks. With none selected nothing
   is checked out. A failure refuses, printing the check's identity and,
   where it differs, its command, its exit status and the last 20 lines of
   its output. When none failed, the output says, before the line that
   reports the merge, how many checks ran and that each passed, or that
   `atelier.ts` names none; a policy that scopes its checks also lists the
   ones that passed and the ones skipped.
   `ATELIER_SKIP` passes a failing check only when its reason names the
   check's identity. What a reason names is read once per merge, against
   every identity the merge has, selected or not (`Skip::naming`): left to
   right, with whitespace made one line, an identity counts where it starts
   the reason or follows a space, quote or backtick and is followed by a
   colon and then a space or the end; the longest written there counts, and
   reading resumes after its colon. Each failure then asks that answer
   (`Skip::pass_named`). So the check `true` is not named by "construe: x",
   and a root check `false` is not named by a reason for
   `desk:printf x; false`. The rule replaced a search for each identity on
   its own, which two review rounds of atelier-wtdg broke with overlapping
   identities.
   A check fails the work itself, not the process, so a reason written for
   another rule must not carry the merge past it (atelier-7ci6, after two
   merges on the Hub went past a failed test run on a reason given for "you
   are not this item's implementer"). Its refusal says that, and how to name
   it: `ATELIER_SKIP='<check>: <why it may fail>' atelier merge`, one
   `<check>:` for each that fails. It prints the reason as one shell word,
   in single quotes, so the shell passes the command's quotes, `$` and
   backticks as written; and names each check in the last line with its
   whitespace made one line. A check
   passed that way has its skip line instead, no line says the checks
   passed, and the last line the merge prints names the check, how it
   failed and that the merge went ahead, and the merge commit is written
   again. Its message is rendered from the same list of outcomes as the
   output: the
   checks that passed, those that failed and that ATELIER_SKIP passed,
   those that did not run because their component's setup failed, those
   skipped because no file they watch changed, and the components that left
   the merged tree. Its trailer reads ``The merge check `<check>` failed
   (<exit>), and the merge went ahead: <reason>``, which `log` and `show`
   print as every rule passed.
8. Confirm the branch tip, the base tip and the checkouts are what steps 4
   to 7 read; otherwise write nothing and say to run it again. Then:
   - **With a forge**, ask it to merge the pull request as a merge commit,
     only at the head checked, with the message of step 6: for GitHub,
     `gh pr merge <number> --merge --match-head-commit <head> --subject
     <subject> --body <body>`, ended after the minute under the lock. The
     commit object of step 6 is discarded; the forge makes its own merge
     commit of the same head onto its base, with that message, trailers
     included. When the forge merges, fetch the base into its
     remote-tracking ref, so this clone reads the merge, and fast-forward
     the local base: in its checkout where one has it out with no changes,
     else by moving the ref. What it cannot bring up to date (a checkout
     with changes, a local base with commits the forge's lacks, a fetch that
     fails) it says, and the merge stands. When the forge refuses, ask why
     (for GitHub, `gh pr view --json
     state,reviewDecision,mergeStateStatus,headRefOid`). Merged after all,
     as when its answer came late, counts as merged. A review or a check
     its branch protection requires that is missing (`mergeStateStatus`
     `BLOCKED`, or `reviewDecision` `REVIEW_REQUIRED` or
     `CHANGES_REQUESTED`), or a branch it requires to be up to date with
     the base (`BEHIND`), stops with exit status 3, changes nothing, and
     says which, quoting both fields. `merge` does not wait for a person: a
     required human review can take a day, and the command is run again
     once it is given. A head that moved refuses as an input that moved,
     a conflict (`DIRTY`) refuses naming the `git merge` that catches up,
     and anything else refuses with what `gh` said.
   - **Without a forge**, move the base to the merge commit: a fast-forward
     of the base's checkout where one has it checked out, else `git
     update-ref` from the tip read. Nothing is pushed.
9. Clean up, as [After the merge](#after-the-merge) says.

`merge` has no flag but `--trivial`, and the bound, the time between
questions and the minute under the lock are constants; debug builds let
tests shorten them through `ATELIER_TEST_CI_WAIT`, the minute to no more
than the bound. The 9 minutes sit under Claude Code's 10-minute limit
on a command in the foreground; a harness with a shorter limit kills `merge`
during the wait, which leaves nothing behind. Run again, it picks up where
the facts now stand: on a branch already merged that is still checked out
it says so, says nothing of merge checks, and deletes the branch where
nothing in the checkout is uncommitted. Its exit status is 0 when it merged or had nothing
left to do, 1 for a refusal, 2 for an error, and 3 when CI has not finished
by the bound or the forge waits on a required review or check.

**Between the checks and the forge's merge.** The checks run on the merged
tree as the base stood when they ran. The forge merges onto the base as it
stands when asked, and another clone can merge in between, which no lock on
this host prevents. `--match-head-commit` keeps the branch's side fixed. A
conflict is refused by the forge. A clash between two changes that each
merge cleanly is not seen by this run's checks; CI on the base after the
merge sees it, and a protection that requires a branch to be up to date
with its base makes the forge refuse instead, which `merge` reports with
exit status 3 and the `git merge` of the base that catches up. A clone
whose remote-tracking base is behind the forge's runs its checks on an
older base still, which is the same gap and is caught the same ways.

**A protected base that requires CI on the head.** The forge then waits for
a run on the exact head it merges. The commit holding a reviewer's verdict
is that head, and it is pushed only by step 3, so the forge waits for one
more CI run after approval than `merge`'s own rule asks for. `merge` reports
that as a required check missing, with exit status 3. A records-only fast
path in CI keeps that run short only where the branch changes nothing else;
for a branch with code it is a full run. That is the price of a protected
base, and where the base is not protected nothing waits for it.

### After the merge

Nothing here can fail a merge that is made: what cannot be done is a
warning.

- **A dropped item's pull request.** When any branch lands a drop of another item,
  Atelier asks the forge for an open pull request from the dropped item's
  branch and closes it. It asks whatever this clone
  has of that branch, since the item may have been started in another.
- **The merged branch goes**, for an item, a mission and a backlog branch
  alike, once this clone's base tip, and with a forge the remote-tracking
  base, holds the merged head. Until then, as after a catch-up that failed,
  both refs stay, so the item is never offered to `start` again, and
  `merge` run again after a fetch finishes this.
- **On the remote**, where a forge is configured: `git push <remote>
  --force-with-lease=refs/heads/<branch>:<head> --delete <branch>`. The
  lease keeps a late push, which a plain `--delete` would destroy. It is
  not `gh pr merge --delete-branch`, which tries to switch a linked
  worktree to the base.
- **Here**, from a checkout still on the branch at that head with no change
  to a tracked file and no new record: `git switch --detach <head>`, which
  changes no file, then `git update-ref -d` of the branch at that commit.
  Otherwise the branch stays attached, so what a skip left uncommitted
  keeps a branch, and `merge` says so.
- **Other local resources.** After landing, automatic cleanup may remove
  clean private publish worktrees whose ownership record, lock and landed
  head agree, and positively landed Atelier branches with no checkout.
  Merge-check worktrees are removed by their own registration. A user's
  detached checkout stays available. A newly claimed backlog branch at the
  base tip has no landing evidence.

### Publishing and pruning

`atelier publish` accepts one `lead`, `set`, `drop` or `close <item>
'<result>'` operation from any checkout. It creates a private worktree
under the common Git directory, records its branch, starting commit and
operation there in Git's worktree metadata, and locks it. It writes and
commits the record there and uses the regular merge path. A clean base
checkout can fast-forward after the forge lands the PR. The printed
`atelier publish --resume <branch>` continues the operation after a
refusal or exit 3 using the prepared branch and PR.

Bare `atelier publish` commits and lands authored records on a backlog
branch. This covers batches, `new`, `new --from` and `close <mission>`
after writing its Result. An incomplete new item, mixed staged and
unstaged edits to one record, or unrelated files need the author's
attention before the batch can land.

`atelier prune` previews eligible branches and worktrees, with reasons
for skips. `--apply` also removes clean checkouts of landed Atelier
branches, clean detached checkouts at merged commits, and landed local
branches the removals free. Landing requires a merged tip and evidence:
a done or dropped base record for a named item or mission, or a backlog
tip that was a merge's second parent. It preserves the main and current
checkouts, locks, dirty and unmerged work, T3 and cache checkouts, and
unrecognized ignored local files such as `.env`. Recognized ignored
build output can be removed with an eligible checkout. `status` uses the
same eligible counts and reports a pile-up at 20 branches or 10 worktrees.

### How `done` is recorded

A merged item is done, and nothing writes `done` at the merge. A started
item's record reaches the base only in the merge of its own branch: the
pre-commit hook refuses a record change on the base, and step 5 refuses any
other branch that brings an item in a started status. So the reader reads a
base's copy in `building`, `in_review`, `changes_requested` or `approved` as
`done` (rule 1 of [Finding a record across
branches](#finding-a-record-across-branches)), with the forge or without it,
and `atelier show` in a fresh clone says done once the merge is fetched.
`done` stays a stored status, written by `close` on an item never started and
by every merge before this change, and read as it always was. `log` finds an
item's merge where its base copy first holds a started status (see [The
log](#the-log)), and `trivial` is on the branch before the merge.

Turned down: a last commit on the branch, setting `done`, made by `merge`
after its checks and pushed before it asks the forge. Under a protection
that requires CI on the head, every merge would wait for one more run on
that commit; the branch would say done before it had merged, and would stay
wrong when the forge then refused; and it is a change to the record after
the approval that no reviewer sees. The merge commit's message, which the
forge lets `merge` write, could carry `done` as a trailer, but a trailer is
not a record and would be one more place to read status from.

The base's record is the item's record from then on, so `merge` deletes the
branch ([After the merge](#after-the-merge)).

## Components

What a component is and does for its user is in the product
specification's [Components](product.md#components). This section is how it
is built and the rules a later change must keep. Mission atelier-8sic built
components as files found by scanning the tree, and atelier-sff0 moved them
into `atelier.ts`.

Each question has one function that answers it, which every command calls
rather than matching globs again:

| Question | Answer | Called by |
| --- | --- | --- |
| What does the base declare? | `projectAtBase`, or `loadProject` for a revision the caller named (`core/src/project.ts`) | every command |
| What does a change declare: a branch, a merged tree, the index or the checkout? | `declaredIn` (`core/src/declared.ts`) | `catalogIn` alone |
| Is that valid in its tree? | `catalogOf` for the base's, `catalogIn` for a change's (`delivery/src/components.ts`) | `select`, `check`, the pre-commit hook, `review` |
| Do the documents it declares hold in that tree? | `documentProblems` (`delivery/src/documents.ts`) | `check`, the pre-commit hook, `merge`, and no other |
| Which checks does this merge run? | `select` (`delivery/src/components.ts`) | `merge`, `affected <base> <head>` |
| Which would it run if this branch merged now? | `forecast`: a virtual `git merge-tree`, or the branch's changes since it forked where that conflicts | `status`, `affected` |
| Which components does a change touch, and whose copy of each holds? | `Catalog.touched`, `touchedBy` (`cli/src/components.ts`) | `reviewStandards` for `review` and `brief`, `heldUserFacing` for `status` |
| Which merged items changed a `userFacing` component and say nothing of usability? | `usabilityQueue` (`cli/src/docs.ts`), with `endings` for the merge that landed each | `docs` |

- **One function knows that a branch's file is run.** `declaredIn` compares
  the files a change's `atelier.ts` is made of with the base's. Where they
  are the same bytes it returns the base's answer and runs nothing. Where
  they differ it asks `trust.ts` and evaluates them in a child process,
  which prints the project as data and is killed after ten seconds. Its
  callers get data and cannot tell which happened, so getting that data
  another way changes `declaredIn` and `trust.ts` alone. The child is there
  for the time limit. It confines nothing: it has all the caller's rights.
- **What a change declares never judges it.** It says which components are
  added, moved, renamed or gone, and whether the file would load once
  merged. Checks and standards of a component both sides hold are the base's.
- **A catalog is valid or does not exist.** Only `catalogOf` and `merging`
  make a `Catalog`, and both validate it. The alternative is a list of
  problems, and Git failing is an error. None is ever turned into an
  empty catalog or an empty selection.
- **A document is not part of whether a catalog is valid.** An invalid catalog
  is a refusal in every command that needs it, and no reason passes it. A
  document that is missing or has a broken link is neither (atelier-4xxn), so
  it stops only the three commands that ask `documentProblems`. The parser is
  loaded, and a document read, only there and in `atelier docs`.
- **Every diff is `--no-renames --ignore-submodules=none`.** A rename counts
  at both paths, and a submodule pointer hidden by `.gitmodules` or local
  config still counts.
- **Whose checks a merge runs (`merging`).** The base tip's, for each
  component the merged tree declares by the same name in the same directory;
  the merged tree's, for one that is new, moved or renamed. A base component
  is `gone`, and reported as not run, only where no component of the merged
  tree has its name: a deletion, or a rename. A move that keeps the name runs
  the branch's checks from its new directory and reports nothing, since that
  name's checks still run. Standards differ on a move: the brief still shows
  the base's copy for that name, since for standards a component is its name.
- **An edit to the policy selects every check.** The policy is the files the
  base's `atelier.ts` is made of and those the merged tree's is, so an import
  the branch adds counts too.
- **One identity set per merge.** `Selection.identities` holds every root,
  component and setup identity in its one-line form. Validation refuses two
  equal ones, and an `ATELIER_SKIP` reason is read against all of them at
  once (step 7 of [Merge](#merge)).
- **Nothing is cached on disk.** A process remembers what each text of
  `atelier.ts` and its imports gave, by its digest, and a failure for five
  minutes. A long-lived `atelier-server` asks only for the base's.

`ts/packages/cli/test/dogfood.test.ts` keeps this repository's own
components honest: it replays every case of `scripts/ci-jobs.test.sh`
against them, failing on any difference from CI's jobs that it does not list
with a reason.

## The log

`atelier log` prints the history of actions. Nothing stores it. It is derived
from Git history, by finding the commits where a record changed in one of
the ways below. Each is one line, and each carries the commit it was found
in. `atelier-core` returns the same history as data (`history`, in
`crates/atelier-core/src/log.rs`), and the command only formats it
(`crates/atelier-cli/src/history.rs`). `atelier-server` does not use it: its
history is read from commit subjects (`ts/packages/server/src/history.ts`).

`atelier log` prints the 30 newest actions, newest first, so a reader
with a cut view sees the last hour and not the first day. It ends by saying
how many older actions it left out and to add `--all` to see them, and cuts
a line over 300 characters to at most 300, ending it with `[cut; add --all
to print it whole]`, since a skip's reason is quoted in full and has run to
2,456 characters. Neither names the command run, so no ID, however long,
takes a line past 300. On the Hub's history of 695 actions on 2026-11-27,
174 KB whole, it printed 6,160 bytes; the actions are at most 9,000
characters, which is 9 KB when they are ASCII. `--all` prints every action, oldest first, each line whole: the
order and form a script relies on, and what `log` printed before the limit.
The scorecard's `freeze.py` and the garden procedure's counter read it.

With or without `--all`, `atelier log` covers everything; `atelier log
<item>` that item's actions; `atelier log <mission>` the actions on the mission, its plan reviews and its
items, an item being the mission's when its record names it: on the base's
tip, else on its own branch, else, as `show` finds a record the base does
not hold, on the first unmerged named branch that adds it, such as the
mission's or a backlog branch. A proposed mission, on its
branch alone, is found there. `--since <time>` keeps the actions committed at
or after an RFC 3339 time or a `YYYY-MM-DD` date, which is that day's start
in UTC, and `--until <time>` keeps those at or before it, before the limit is
applied. `--summary` (implemented in `crates/atelier-core/src/summary.rs`,
mutually exclusive with `--all`) summarizes the items merged in `[since, until]`
from their full histories — medians and worst items for `building`,
`in_review`, `changes_requested` and `approved`, rounds, take-overs, disputes
by outcome, skips by rule, current non-proposed open and blocked item counts
by status, unsettled deferred findings, and up to six prioritized items for
thread reading — replacing fragile `awk`/`grep` pipelines in the garden
procedure while keeping off-Git Scorecard measures (tokens, interventions,
defect classification) outside the binary. An ID no record has on the base's tip or on a branch named for it is
refused as `show` refuses it.

| Line | Found where | Thread shown |
| --- | --- | --- |
| plan | A mission's record first appears `open`, with no lead or Result, and its `created_at` at most 24 hours before the commit | Its first planner |
| start, take-over | An item's `implementers` gains an entry | That entry |
| submit | An item's status becomes `in_review` | The item's holder |
| review, take-over | A review file appears, or its `reviewers` gains an entry | That entry |
| verdict | A review's verdict is set, on an item or a mission | The review's holder |
| merge | On the base's first-parent line, an item's copy first holds a started status, or becomes `done` in an Atelier merge made before the branch model | The item's holder |
| plan-merge | A merge on the base's first-parent line brings a mission to the base `open`, or changes the plan of an agreed one as `merge` judges it: a plan section of `mission.md`, or another file in its directory but `notes.md`, `architecture.md`, `decisions.md` and `reviews/` | The mission's latest planner |
| settle | A finding gains `Taken` or `Dropped` | The thread in that line |
| lead | A mission's `lead` is set or changes | That entry |
| ready | Only in history from before items were open: an item's record comes to spell its status `ready`; on a mission in the old form, its status | None; the name given with `--by` |
| drop, close | A status becomes `dropped`, or `done` outside a merge | None |
| merge, change | A record changed in a commit that passed a rule, with none of the above found on that record, such as a `set` of a started item, the merge of one, or in old history a `ready` of an item ready already beside one that was not: `merge` for an Atelier merge, else `change`. An Atelier merge's record is the item or mission its `Atelier-Merge:` names, or, for a backlog branch, each record the merge changed | The thread that passed the rule |

Where a commit passed a rule and names the thread that ran the command
(`Atelier-Skip-By:`, see Hooks and the bypass), the line of the action
that commit is for shows that thread instead of the table's. A lead that
merges an implementer's item past a rule is shown as the lead, not as the
item's holder.

A skip is shown on the line of the action whose commit carries its trailer,
which is every action where Atelier makes the commit or prints the commit
line. Those are `start`, with `plan`, the commit of `start --mission`;
`submit`; and `merge`, with `plan-merge`, whose trailers are in the
merge commit's message whether the forge makes it or `merge` does, a
take-over of an implementer, which `start` commits, and `verdict`,
`drop`, `close` and `lead`, whose printed commit line carries them. Each
record the commit changed shows the skips once: on its actions of those
kinds, so the `review` line beside a verdict on the same item does not
repeat them; else on all of its actions, as a `settle` in a commit that also
creates an item; else on a `change` or `merge` line of its own (below).

### A line

```
2026-11-11T16:18:29Z 0a772ac96 atelier-6w8d verdict thread:r1 3-kvll approve; in_review -> approved
```

Each line holds, in this order: the commit's committer time in UTC, to the
second; the commit, as Git abbreviates it; the record's ID; the action; the
thread the table gives, or `-` where it gives none; then what changed, and
last each skip as `skip <rule>: <reason> (by <thread>)`, naming the thread
that passed it, or `(thread not recorded)` for a commit made before
2026-11-18, whose trailer holds the rule alone. The first five are separated by
single spaces and hold no space. What changed and the skips are the rest of
the line, in parts separated by `; `, with any line break in them made a
space. A thread's identity is printed whole, as the record holds it, so a
Codex subagent reads `<parent>/<child>`.

A status move reads `<from> -> <to>`, each spelled as a record spells it,
so an old item's `draft` and `ready` stay as history has them,
and `new` stands for the status of a record the commit added. What changed
holds:

| Action | What changed |
| --- | --- |
| plan | The status move, as `new -> open` |
| start | The status move, when the commit made the item `building` |
| take-over, of an implementer | `from <former implementer>`, then the status move as for start |
| submit | The status move, as `building -> in_review` |
| review | The review's name, as `1-c27c` |
| take-over, of a reviewer | The review's name, then `from <former reviewer>` |
| verdict | The review's name and `approve`, `conditional` or `changes`, then the item's status move when the commit made it `approved` or `changes_requested` |
| merge | The status move, as `approved -> done`, then `trivial: <why>` for a trivial merge, and the merge commit's branch |
| plan-merge | `amendment`, when the plan was agreed already |
| settle | `<finding> taken into <item>`, or `<finding> dropped: <reason>` |
| lead | `from <former lead>`, when the lead changed |
| ready | The status move, then `by <name>` |
| drop | The status move, then the reason the record's `Dropped:` line gives |
| close | The status move |
| merge or change, for a passed rule alone | Nothing but its skips |

### The walk

One `git log` lists every commit that changed a file under
`.atelier/items` or `.atelier/missions`, from the base's tip and the tips
of every branch the convention names, record and backlog branches, local
and the forge's remote-tracking ones (`Repo::walked`), parents before
children. A record found by its branch's name, as a proposed mission, is
read at the tip `show` reads: the local or remote-tracking one that
contains the other. Each commit is listed with its
parents, committer time, trailers, and the old and new blob of each record
it changed. The repository's one `git cat-file --batch` process reads those
versions. An action is found by comparing a record's two versions across one
commit, so no record's history is read on its own, and `log` starts the
same few Git processes however many records and commits there are. Git
lists each commit once, so each action is printed once. A second `git log`
lists the base's first-parent merges that changed a file under
`.atelier/missions`, for `plan-merge`: the walk lists no files for a merge,
and the parents it gives are the nearest listed commits, which drop a base
that had no record yet.

- **Both sides of every merge.** Given paths, `git log` simplifies history:
  it follows only the side a merge matches on those paths, and the other
  side's commits are lost once no branch names them. `log` passes
  `--full-history`, so it follows both. Under the branch model a merge
  writes nothing of its own, so when the base has not moved since a branch
  left it, the merge's tree is the branch's, and without the flag `git log`
  would follow only that side; a merge of a branch whose record changes
  were undone matches the base's side, and would lose the branch's. The
  scenario tests of both cases fail without the flag. Merges made before
  the branch model set their item `done`, matched neither side, and are
  read the same way.
- **Merges.** A commit with one parent is compared with that parent. A merge
  commit on the base's first-parent line that first brings an item's copy
  to the base in a started status, or, before the branch model, an Atelier
  merge that set it `done`, gives only that item's `merge` line, from the
  item on the merge's second parent against the item in the merge: what its
  branch brought is found on the second-parent side. The forge's merge and
  `merge`'s own are read alike, and a merge someone made by hand on the
  forge is read the same way. A merge that agrees or amends a mission's plan
  gives that mission's `plan-merge`, which is never `merge`, so a count of
  `merge` lines counts no plan as an item. A merge of a mission's or a
  backlog branch gives no other line of its own: the actions its branch
  carried, such as a `drop` or a `close`, are found on the second-parent
  side. Any other merge commit gives no line.
- **The cutover's conversion commit is read like any other.** Each record
  it added shows its actions at that commit's time, as `new -> <status>` and
  every thread its record names. Nothing special-cases it; a reader who
  wants the time after it uses `--since`. Records have no version 3 history
  from before their conversion, so when those missions were planned or
  agreed is not in the log: `plan`'s 24 hours keep a mission converted days
  after it was created from reading as planned at the conversion.
- **A version that does not read.** History can hold a record that was
  invalid at one commit, or not UTF-8. `log` passes that version over,
  compares the versions on each side of it, and says on standard error
  which commit and path it passed over. `git log --parents` gives each
  commit the nearest listed commits as its parents, so what a commit passed
  over is carried to the next commit on its line of history: the same
  broken blob after two different versions stands each time for the one
  before it there.
- **Time and order.** A line's time is its commit's committer time. Lines
  are ordered by it, lines of one commit keep the order of the table above,
  and commits of one time keep Git's order, parents first.

A caller may give the walk a deadline (`history_until`), as the Rust Desk did:
its Git listings are killed then, it reads no further commit, and it is an
error rather than part of a history. The command gives none.

In astromech on 2026-11-11, `atelier log` from a debug build printed 88
lines in 0.06 to 0.08 seconds, starting six Git processes.

What `log` does not show: `new`, `set` and edits to a record's text, which
Git's own log has, so when an item was filed is read from its
`created_at` and not from `log`; the executing thread of `drop`
and `close`, which no record holds; and a skip in a Git hook, which leaves
nothing in Git. A skip on a command that makes no commit shows once the
commit it prints is made, since that commit carries it.

`log` sees commits, not commands. Actions on different records committed
together appear as separate lines with one time. Two actions on one record in
one commit appear as their net change: an item filed and closed in the
same commit shows only as closed. An action undone before it was committed does
not appear.

The walk covers the base's history, the second-parent side of each merge,
and the tips of unmerged branches, so an item's actions stay
visible after its branch is merged and deleted. The old tool's history
reader for the debrief followed first parents only and lost them.

`log` adds nothing up. Time in each status from `building` on, rounds per item,
roles taken over and skips are counts over its lines, and the
gardener's procedure, not the binary, says which to take.

## Hooks and the bypass

`atelier setup` installs three Git hooks into the clone's hooks directory,
which all its worktrees share. Each is a one-line script that runs
`atelier check --hook <name>` with Git's arguments and input, so the rules
live in the binary (`atelier-cli`'s `check.rs`). A hook is Atelier's when it
is that script byte for byte and executable; run again, `setup` changes
nothing and says so.

- **A hook the clone already has** is kept: `setup` moves it to
  `<name>.local` and says so, a symbolic link moved as a link. Once its own
  rule passes, `check --hook <name>` runs `<name>.local` as Git would: only
  if it is executable, through the shell when it has no `#!` line, and with
  the same arguments and input. For pre-commit and pre-push a failure of the
  kept hook refuses the commit or push; for post-checkout it is printed and
  the checkout still succeeds. A `setup` stopped between moving a hook and writing its own leaves no hook
  and the kept one in place, and run again writes Atelier's.
- **Where `<name>.local` is taken** as well, by a hook that is not
  Atelier's, `setup` refuses and changes no file, and says to put both into
  `<name>.local` and remove `<name>`.
- **Where `core.hooksPath` points Git** outside the Git directory the
  worktrees share, as to a directory of each worktree's own or one shared
  with other clones, `setup` refuses and changes nothing, and names the
  shared directory to copy the hooks into and point `core.hooksPath` at.

The cutover's rollback restores a clone's hooks directory from a copy, so
`setup` has no undo of its own.

| Hook | Rule |
| --- | --- |
| pre-commit | Every staged record parses and validates: a `mission.md`, an `item.md` or a review file. An `atelier.ts` in the index that differs from the base's loads and validates. The declared documents the commit changes hold (`documentProblems`), or all of them where it changes `atelier.ts` or a file it imports; a reason passes this. `check` and `merge` read them all. Other files under `.atelier/`, such as a mission's documents and an item's artifacts, are not examined. Where a record's status differs from the one in `HEAD`, the action table lists that change. A commit made on the base branch that adds, changes or deletes any file under `.atelier/` is refused, naming `start --backlog <slug>` and `start --mission`. The conditions of an action are the command's to check, not the hook's. |
| pre-push | The base receives only merges. With a forge configured, any push that moves the base is refused, naming `atelier merge`, since the forge makes every merge. Without one, each new commit on the base's first-parent line must be an Atelier merge: two parents, and the `Atelier-Merge:` trailer that `merge` writes in its message's last paragraph. What a merge brings in on its second parent is not examined. |
| post-checkout | None. On a branch switch it prints what `status` prints. |

A conflict-resolved catch-up commit on an item branch may import a lifecycle
record whose status differs from `HEAD` when the staged file is byte-for-byte
identical to the incoming base's file. The hook reads the base name and forge
remote only from `HEAD`'s committed config. Git's worktree-specific `MERGE_HEAD`
must name exactly one full commit ID, equal to the current tip of either
`refs/heads/<base>` or `refs/remotes/<configured-forge-remote>/<base>`.
The staged config must equal `HEAD`'s config. Parsing and staged-record
validation still run, and commits on the base still cannot change records.

The supported route is to fetch the configured forge remote's base, then run
`git merge <remote>/<base>` on the item branch (or `git merge <base>` for a
local base). Resolve conflicts, retain imported lifecycle records exactly as
that base committed them, stage the result and run `git commit`. If a lifecycle
record needs edits too, commit the unchanged import first and make those edits
through the lifecycle commands afterwards. A config change must be handled
separately before retrying the catch-up. An older base tip, another remote,
multiple incoming parents, an ordinary commit without merge state, an edited
import, or malformed or invalid records receives no exception. This changes
only the hook's lifecycle comparison; review, merge and pre-push policy stay
in force. Git refs and merge state are the authority within the local clone;
this rule is not authentication of a remote server or a defense against someone
who can rewrite that clone's refs.

`atelier check` reads every record in the checkout, tracked or not and
ignored or not, as the commands do, one file at a time
(`records::load`), so one that does not parse leaves the rest
read and validated. It prints each problem with its file and field, exits 1
when it found one. A review
whose item or mission is missing or does not parse is a problem of the
review's own. It needs the base's `atelier.ts` to load, in a clone that trusts
it, and reports what is wrong with the checkout's own copy.

- **pre-commit** reads the index Git gives it, through the commit reader's
  `staged`, and validates every record there against the others. The
  problems it refuses are those of the records the commit adds or changes
  from `HEAD`; a record deleted, or a commit's other records, are not
  judged. A record renamed is judged at its new path. With no `HEAD` yet,
  no status is compared. The commit is on the base when the checkout's
  `HEAD` is the branch Git names as the base; a commit in a
  detached checkout is not, since it reaches the base only through a
  branch.
- **pre-push** reads the base's name and the forge from `atelier.ts` at the
  base's tip and judges each pushed line whose remote ref is the base,
  whatever the local ref; a deletion adds nothing, and a push of the commit
  the remote has moves nothing. The new commits are those on the local
  commit's first-parent line not in the history of the remote's old commit.
  When the remote has no base yet, or this clone lacks its commit after a
  force push, every commit on the line is new, so the first push of a
  repository's history is refused, and passes only as a skip. The rule it
  replaced let a commit that changed only `.atelier/missions/` and
  `.atelier/items/` through, for planning committed on the base, and
  refused one that set an item `done` while its branch existed; both went
  with planning on the base.
  Its way out is run as printed, so it prints steps only where they lose
  nothing (`check::way_back`): the local base is at the commit pushed,
  strictly ahead of the remote's old one, and is the tip `start` branches
  from. The branch `start --new` makes there then holds the commits, with
  no cherry-pick, and `git reset --keep <old>`, in the checkout that has
  the base out, puts the base back with uncommitted changes kept in the
  working tree, unstaged; Git
  refuses `branch -f` of a branch that is checked out, and it is printed
  only where none has the base out. The two are one `&&` line, so a
  `start` that fails leaves the base holding the commits. Where changes
  overlap, `reset --keep` refuses and the hook says to stash, reset and
  apply them on the new branch. Anywhere else, such as a push of another
  branch to the base or a base the forge's has moved past, it prints no
  reset, which would orphan the commits or move the wrong branch.
- **post-checkout** ends in success whatever it finds, a panic included:
  when `status` fails, as on a record that does not parse, it prints why.

A refusal is printed on stderr with exit 1, inside the Git command's own
output. It names each rule broken, each file or commit (its short ID and
subject) that breaks it, and the way out. A record that does not parse is
listed apart, as no rule. The pre-push hook reads no record of the commits
it judges, only their parents and trailers; a push from a clone
whose base's `atelier.ts` does not load, or is not trusted, is refused that
way, since the file names the base and whether a forge is configured.

`ATELIER_SKIP`, set to a reason, lets every rule one command or hook meets
pass. A rule is a refusal that depends on the state of the work or on who
asks. The variable is the whole interface: no flag, no config, no list of
rule names.

- **One place.** Every refusal of a rule goes through `atelier-core`'s
  `Skip::refuse`, given the rules it breaks, each said in one line, and its
  text, which ends with the way out. A refusal is data (`Refused`): its
  rules, its text and its way out. Without a reason the command's refusal
  ends with the skip, after the way out. With one, each rule passes: the command
  prints `Skipped with ATELIER_SKIP: <rule>: <reason>` for each and goes
  on, and where Atelier makes the commit (`start` and a take-over, `submit`
  and `merge`, whose message the forge's merge commit carries), `git
  interpret-trailers` adds a trailer
  `Atelier-Skip: <rule>: <reason>` for each to its message, after `merge`'s
  `Atelier-Merge:`, and then one `Atelier-Skip-By: <thread>`, the thread
  that ran the command (2026-11-18, atelier-nv22). A command that writes files and makes no commit, such as
  `set`, `close` or `verdict`, puts the same trailers in the commit
  line it prints, as `--trailer` arguments (2026-11-18, atelier-mtzj, so a
  lead's departure on one is kept). The thread is its own trailer so that a
  binary from before it, which reads only `Atelier-Skip`, reads the commit as
  it always did; a commit from before it has none, and is read as not saying
  who passed the rule. `skip.rs` writes the trailers (`Skip::trailers`) and
  `log.rs` reads them back. Each passed rule is shown in two places: at the
  end of its action's line in `atelier log`, with its thread, and on the page
  `atelier show <mission>` prints, under `Rules passed:`, one line per rule
  that a commit of the mission or of its items passed: `<item>, <action> in
  <commit>, by <thread>: <rule>: <reason>`. That section is left out when the
  mission's commits passed none. Both read the mission's log, so they agree
  on the thread and say `thread not recorded` for an old trailer alike. Whitespace in the reason and in each
  rule is made one line. A skip in a hook writes nothing; it shows in the
  transcript as the variable on the command, which is where the scorecard
  counts it. Atelier's own `git commit` and `git
  push` pass on what the hooks printed, so a rule a hook skips there is
  printed too. The reason and the rules passed are one value per
  invocation, a `Skip`, which its caller makes: the command once per
  process, from `ATELIER_SKIP`, and a program that links `atelier-core` once
  per action it calls. It needs no repository, since `check` and the hooks
  pass rules before one is opened, and it outlives any one, since `merge`
  opens several and prints its skips after the last. Whatever opens a
  repository, makes a commit or prints the outcome is given it, so a rule
  passed reaches that invocation's trailers and output and no other's.
- **All or nothing.** The skip passes an action's refusals, and is offered,
  only when every one is a rule: `actions::refusals` gives them all, where
  `check` gives the first. Otherwise the first is refused as before, with
  no skip offered.
- **Rules:** a role, a status and a holder of the action table, and its
  conditions; a merge check that fails, which a skip passes only when its
  reason names the check (step 7 of `merge`); CI that failed, and CI whose run
  has not finished, which a skip passes without waiting (the "not yet" at
  the bound is no refusal and offers no skip); a record-writing command run
  on a kind of branch the action table does not give for its change;
  `set` on a done or dropped item or mission; `lead` on a mission that is not agreed; a
  record that reads and does not validate, in what a writing command
  writes, in `check` and in the pre-commit hook; a status changed as no action
  on that kind of record (an item or a mission, `actions::changes`) changes
  it; a record change committed on the base; a push that moves the base
  with a forge configured, or, without one, brings a commit that is not an
  Atelier merge; a plan missing required verdicts or finding answers; and
  `merge`
  with uncommitted changes in the branch's checkout or in the base's. Changes a skip lets stay are left in
  their checkout, and `merge` confirms them unchanged,
  index entries, modes and contents, and a submodule's commit and its own
  uncommitted changes, with its other inputs.
- **Not rules:** a record that does not read; a malformed response at
  `merge`; code on a mission's or a
  backlog branch, which needs an item and its review, since no code merges
  unreviewed; deletion of a mission record; a plan changed on an item's branch;
  an ID, a mission or a finding
  that does not exist, and a finding settled already; a missing or
  malformed argument; a command run where it has nothing to act on: off the
  item's branch it writes, with no review file of the round to record a
  verdict in, or `review` of a plan on an
  item's branch, where `verdict` is the item's; `start` where branch `<id>`
  exists, and a take-over where it does not; a merge that conflicts, and inputs that
  moved while `merge` ran; a Git or forge command that failed; `setup`
  where a hook it would keep is taken, where `core.hooksPath` points
  outside the clone, or where a harness's settings do not read; and the
  clone's own kept hook. With a reason set, each of these ends with a line
  saying it cannot be skipped; without one, it does not mention the skip.
- **A blank reason**, empty or only whitespace, is refused by every command
  and hook with a line saying a reason is needed. The post-checkout hook
  prints that line and still succeeds.

`status` begins with one line, naming `atelier setup`, when the directory Git runs
the clone's hooks from has none of Atelier's.

## The forge

The forge code, `forge.rs` in `atelier-cli`, was copied from the old
`atelier-app` with one change to its interface: it takes the forge section
of the config, whose CI workflow is optional, where the old one took
`workflow_policy::ForgeConfig` with a required workflow name. Its behaviour
stayed, and its contract tests came with it. The merged-tree checkout, the
merge commit and the push lived in the old `atelier-cli`'s `merge.rs` and
`merge_push.rs`, bound to `WorkflowPolicy` and `RecordIndex`. They were
copied and put on the config and item types, and their contract tests were
rewritten against the new command.

One more thing was kept, because it is the kind a rewrite loses by
accident. The old merge protected itself against the world moving while its
checks ran. `merge` holds an exclusive lock on `atelier-merge.lock` in the
Git directory every worktree of the clone shares, from the read after its
wait for CI to its end, so a second merge waits for the first and then reads
the base it left. The wait itself holds no lock, so a merge waiting for CI
does not hold up another item's merge, and what it read before the lock is
read again under it. `merge` is the only command that takes the lock, since
it is the only one that merges. The lock orders merges in one clone; with a
forge, merges from different clones are ordered by the forge, and step 8 of
[Merge](#merge) says what that leaves open.
After the checks, and before it writes anything or asks the forge to merge,
it confirms that the branch tip and the base tip are the ones the checks
ran on and that the work checkout has not changed, nor, without a forge,
the base's checkout, which only then is merged into; and it refuses if any
has. With a forge both stay: the lock keeps two merges in one clone from
checking one base for two branches, and the confirmation keeps a commit
made during the checks from going unchecked, which `--match-head-commit`
alone would catch only once pushed. The lock and that confirmation were copied from the old `merge.rs`,
`mutation_lock` and `committed_snapshot.rs`, with tests that move the base,
move the branch, change the checkout and run two merges at once. The parts
of that code that guarded against tampering with file modes and index flags
were not carried over. A merge killed during its checks leaves its temporary
worktree behind; the next merge, holding the lock, removes it.

`forge.rs` and the merge code live in `atelier-cli`, with the Git calls
only they make; `atelier-core` runs no forge command and no merge.

Nothing else from the old merge was carried over: not the gate code, the
polling in `merge_wait.rs`, nor `merge_sync.rs`. The wait for CI was written
new. `submit` pushes the branch and opens its pull request with the same
code as `merge`.

The forge's part grows by three calls under the branch model: `merge` asks
it to merge a pull request at a given head (`gh pr merge --merge
--match-head-commit`), reads why it will not yet (`gh pr view --json
state,reviewDecision,mergeStateStatus,headRefOid`), and `start` pushes a
new branch without force as the claim. Pull request reviews and comments are still not read:
a required human review is something the forge reports as missing, not a
verdict Atelier records.

## Site

The tool has no site, and no Node step in its build or release. The old
tool's site went with its workspace at the switch; [Tried and
removed](#tried-and-removed) says why.

T3 Code's Atelier frontend, in the owner's fork of T3 Code, is where the human
sees the work. It reads `atelier-server`, a second executable built from
`ts/`, which reads records through the core at any commit, from the base and
every branch the convention names, as `list` and `show` do, and fetches on a
timer of its own. The server draws no page, changes no record and answers on
loopback alone. Nothing in the tracker reads it, and no check or merge depends
on it. [atelier-server](architecture/server.md) says how to run it, and [its
API](architecture/server-api.md) gives every answer. The web app it served
before that, the Desk, is in [Tried and removed](#tried-and-removed).

## Transition

The installed binary is one per host and the installed skill is one per
host, so the process changes for every repository on a host at once. The
move to this tool is one step per host.

**On this host, on 2026-11-11.** At the time the human named, the switch
(atelier-u1ko) merged: it deleted the old workspace and moved `next/` to the
root as version 0.5.0. Within four minutes one run of
`scripts/cutover/cutover.sh` converted atelier, astromech, demiurge,
life-on-rails and cosplay-studio, installed the binary and the skill,
stopped the old site's service, pushed each converted base and closed the
cutover item, atelier-wd1i, the first action the new tool recorded. It stopped
nowhere, and no rollback was needed. In each repository `--verify` matched
a fresh conversion of the recorded base, `atelier check` passed, and the
counts were those the conversion printed: 133 items and 7 missions in
atelier, 240 and 4 in astromech, 19 and 1 in demiurge, 47 and 3 in
life-on-rails, and 37 and 7 in cosplay-studio. The first item under the new
tool, atelier-2mlh, then made CI check the records with the tree's binary
only.

What is still to come:

- **The work host adopts.** It does not convert: its remotes are already
  converted, and until it adopts it must not fetch a repository that has
  been. It adopts with `scripts/cutover/cutover.sh adopt`, run from a fresh
  clone of atelier's converted master made for the purpose, which is where
  it gets the reviewed script, the tool's source and the skill without
  moving any checkout it works in. In order: the preflight, with each base
  allowed to be behind its remote and never ahead; the binary installed
  from that clone; the skill installed by the command the settings give,
  since hosts install it differently; the old site's service, where the
  host has it, stopped and disabled; each clone's base moved to its
  remote's converted tip, its main worktree put on the base and `atelier
  setup` run, as on this host; and the acceptance checks without CI's, with
  the count of items and missions read by `atelier check` and printed. It
  converts, pushes and closes nothing. `rollback.sh` undoes it from its
  journal and pushes nothing: hooks, refs (remote-tracking refs included)
  and worktrees back to what was recorded, the fallback release
  reinstalled, and the skill and the service as they were. The page for the
  day is [scripts/cutover/README.md](../scripts/cutover/README.md#another-host-adopts).
- **`scripts/cutover/` is deleted** once the work host has adopted. Nothing
  else is left to clean up, since the old workspace went whole at the
  switch.

## Testing

The test files named here are the Rust workspace's, which Git history keeps
(see [Workspace and crates](#workspace-and-crates)). `ts/README.md` says
which Bun test ports each one.

- One scenario test per lifecycle path, driving the real binary in a scratch
  repository: the plain path; changes requested and fixed over two rounds; a
  rebuttal withdrawn, and one kept and then kept at defer; a trivial
  merge; an item with no files; a mission from `start --mission` through two
  plan reviews and its merge to closed; an implementer taken over in
  `approved`; a reviewer taken over mid-round; a former implementer refused
  as reviewer, and a planner refused as plan reviewer; two
  clones of one remote starting one item at once; a started item dropped on
  its branch from another clone, then refused at merge, in both orders; a
  record-only branch merged on `check`, and one carrying code refused.
- Rounds (`crates/atelier-cli/tests/rounds.rs`): a plan's and an item's
  diff since the last round, with a merge of the base, a lost commit and an
  edit taken back; a proposal eligible after two verdicts and answers even
  when a later round disagrees; one-reviewer amendments; and the lead's ruling
  at
  round 3.
- Disagreements (`crates/atelier-cli/tests/disputes.rs`): a rebuttal
  withdrawn and one kept, then lowered, each as `list --disputed` shows it
  before and after its next round; a mission's rebuttal and split plan
  round in `list --disputed --mission`, `show <mission>` and its lead's
  `status`; `escalate` and `decide` refused as unknown commands; and an
  item whose question was decided as defer before they were removed, which
  `check`, `show`, `list --deferred` and `drop` read as they did.
- A branch's end (`crates/atelier-cli/tests/cleanup.rs`): a started item
  dropped on one backlog branch, with its pull request closed; a stale
  clone's `start`, take-over and `submit` after a merge or a drop, and a
  claim or take-over racing one; the deletion of a merged branch, kept on a
  failed catch-up and a late push; and a commit on a detached HEAD, with
  `refs/t3/` checkpoints, not orphaned.
- The protected base (atelier-t5am): against a local remote whose hook
  refuses every push to the base, the item loop, a mission's plan and a
  backlog branch all merge through the forge's contract-test double; the
  same script with no forge configured merges by moving the local base.
- Unit tests on the action table: every action from every status.
- `log` (`crates/atelier-cli/tests/log.rs`): the plain path prints its actions
  in order with the right threads, and the same lines after the item's
  branch is merged and deleted; a take-over shows both implementers, and a
  review taken over both reviewers; a deferred
  finding settled on a gardener's branch and merged; a mission's plan
  reviews, `lead` and `close`, with its item dropped; a plan's `plan`, its
  `plan-merge` and each amendment's, never a `merge`, and no `plan` for a
  converted, led or finished record; an item
  merged by the forge, whose base copy stays `approved`, shown as merged; a skip on its
  action's line; `--since`; two actions on one record in one commit as their net
  change; a version that does not parse passed over; a branch's actions after
  a plain merge that matches the base, which fails without
  `--full-history`.
- An item filed on an item's branch by its implementer, its reviewer or
  another thread, before or after approval, commits through the hook, shows
  as proposed in another clone and is open on the base once the branch
  merges, with no further round; any other change to another item's record
  is stale; a drop of that branch names each, and its commands carry them.
- `new --from` on a deferred finding of a done item writes `Taken:` with the
  thread, and `list --deferred` no longer shows it; settling it again is
  refused; settling a finding of an item that is not done is refused.
- Hook scenarios in a scratch repository: a commit of an invalid record
  refused; a commit of a status change the action table does not allow refused;
  a commit on the base that changes a record refused; with a forge, any
  push that moves the base refused; without one, a push of the base holding
  a plain commit refused, whatever it touches, and one whose new commit is
  an Atelier merge of a branch with ordinary code commits allowed; a push
  of any named branch
  allowed whatever it holds; the refused push allowed with `ATELIER_SKIP`
  set, and the skip printed; a branch switch printing `status`, and one to
  a branch holding a record that does not parse succeeding.
- `ATELIER_SKIP`: each kind of rule passed, its line printed, and its
  trailers, with the thread, in the commit of `start`, `submit` and
  `merge`; a lead's merge of an implementer's item past a rule named as the
  lead's in `log` and in `show <mission>`, and a trailer without its thread
  said to be one in both; a mission set
  from `dropped` back to `open` by hand refused, and one closed from `open`
  allowed; a blank reason refused by the commands and the hooks;
  and each kind of refusal that is not a rule refused with the variable
  set, saying it cannot be skipped.
- `merge` with CI still running: it waits, holding no lock, and merges as
  soon as CI passes or refuses as soon as it fails; at the bound it stops
  with its "not yet" exit status and changes nothing, also when the forge
  fails or never answers, and names the run the last answer named when a
  later question is cut off. A question under the lock that never answers
  is ended within the bound. A run that passed on the commit `submit` pushed
  still counts after `verdict approve`; a run before a new item was filed still
  counts, but a run
  before a code or config change does not. A merge killed during the wait leaves
  everything as it was, and another item's merge completes meanwhile.
  Changes made during the wait are judged under the lock: a new base, a new
  merge check, a code edit that needs CI again on the new head, a changed
  requirement.
- A fresh-agent scenario, run by the eval harness (`loop` in
  `evals/agent-factory/`): an agent given only "run `atelier status`" takes
  an open item to done. It is run with Claude Opus and with a Codex model.

## Tried and removed

Each of these was built and taken out. Do not propose one again without new
evidence.

| What | Why it went |
| --- | --- |
| A SQLite cache of records | Slower warm (250 to 310 ms) than parsing every record (62 ms for 973 issues) |
| Transition actions with side effects | A rules engine nobody could predict; removed in the October rebuild |
| A review provider, review rooms, Forgejo pull requests | Reviews belong in the repository |
| Evidence gates | They checked that a receipt existed, not that it was true |
| A configurable workflow file | Never tuned per project; each lifecycle change meant editing every repository |
| A hard limit on lines of code | The October limit of 20,000 held for a day, and a limit rewards shaving lines |
| Sessions as records | Attribution is a field on the record that the action writes |
| Records on a separate branch | Records with the code are the reason the tool exists |
| A plan as its own branch | Removed in October 2026 because grooming touches many items and planning branches collided. Restored on 2026-11-13 (atelier-to83), with what was learned: the collisions came from long-lived branches that carried grooming across the whole backlog, not from a plan having a branch. A mission's branch now lives only until its reviewed plan merges, grooming goes on short `backlog/` branches, two branches that touch one record meet as a merge conflict, and `atelier check` on the merged tree catches two that are each valid and contradict each other. Planning on the base, which replaced it, needed direct pushes that a protected base refuses and kept unagreed drafts on the base |
| `land`, a check an agent had to run | Agents forgot it, or hid its refusal behind a pipe; a pre-push hook runs without being remembered and fails the push itself |
| Waiting for CI inside `merge`, for as long as `--wait` and `--timeout` said | A command that sleeps for minutes fights the harness, and one network timeout failed it. It came back on 2026-11-10 in another form: bounded at 9 minutes, under the harness's limit, with no flag, holding no lock, and counting a failed question to the forge as not finished. The thread that runs `merge` is a delegated child that nobody wakes when CI finishes |
| An item's approval going stale on any change outside its own directory since the reviewed commit (`Condition::Stale`), removed 2026-12-03 (atelier-ds10, mission atelier-m17y) | Across 102 reviewed items, 17 ran 18 rounds after already being approved because the approval went stale: 13 from a `git merge` of the base, 5 from one-line CI, whitespace or nit fixes. None caught a bug; 17 re-approved at once, and the one `changes` was a trailing blank line. CI and the merge checks already judge the head. What it still guards is kept narrowly: the item's Goal, Done when and Scope, and an unticked Done when line, hold the merge. Plan-review staleness was also removed in atelier-wrwr |
| The Desk: the web app in `desk/` and `/embed`, its pages in a frame inside T3 Code (mission atelier-z4cr, 2026-11-11), removed 2026-12-30 (atelier-z5cd, mission atelier-w6hj) | It gave the human pages of their own, apart from the conversations in T3 Code. T3 Code's Atelier frontend came to show the same records beside those conversations and became the one the human uses, so the app was a second interface to keep in step, with its own build, CI job and dependencies |
| The routes only the Desk used, removed 2026-12-30 (atelier-ey7h): `POST /api/action`, which stopped a mission or recorded an answer, `/api/sessions`, which started a planning session, and `GET /api/embed`; with them the fields `can_stop` and `can_answer`, and the `link` of a piece of news | They let any program that reached the server write records and start agents, with no sign-in, and lost their only client with the app. A mission is stopped with `atelier drop`, and a planning session is a thread started in T3 Code. The server now changes no record |
| `atelier-server` on an address other machines reach, such as the host's tailnet address, which the installer added by itself, removed 2026-12-30 (atelier-wyy7) | A browser on another machine needed it to open the app. The server has no sign-in, so whoever reached the address read every repository it serves. A T3 Code frontend on another machine comes through T3 Code's own tunnel, which signs people in and arrives on loopback |
| `POST /api/library` and `POST /api/private-notes` in `atelier-server`, with core's `ProjectLibrary` and `PrivateNotesReader` behind them (built as atelier-aijn, atelier-4ik1 and atelier-8o79), removed 2026-12-30 (atelier-zhj8, mission atelier-w6hj) | They searched files outside the tracker's records: committed Markdown of projects granted in one file on the host, and saved notes of private folders granted in another. T3 Code's own file search does that job for the frontend, their only client, so they were readers of private files with no caller. `atelier open` still follows one link to a granted project ("Portable project link reads") |

Mission atelier-to83 considered these, or planned them and took them out
of its plan before any was built (2026-11-12 and 2026-11-13):

| What | Why not |
| --- | --- |
| A mission integration branch: items merge into the mission's branch, which merges once at close | It fixes additions mid-mission and gives one human gate per mission, but it is the long-lived feature branch: late conflicts, late delivery and a large final merge. Raised and dropped several times, last as atelier-w0su. Items merge to the base one at a time, and a change that cannot land in pieces is hidden in the code by its mission's plan, as the 0.5 rewrite was in `next/` |
| Records in a database, with the Desk as the service | Consistent with itself, not with the code, which is still on branches. Every checkout, sandbox, eval clone and host would need to reach it, a pull request could no longer carry its record, and mission documents would stay in Git anyway, leaving both |
| A branch per running mission as the lead's claim | It solved an exclusion nobody needs: nothing that reads `lead` needs it to be a lock |
| Approval read from GitHub's reviews | GitHub cannot tell the human from an agent on one account, and a second account is against its terms. Dropped on 2026-11-10 for this reason, with the whole idea of plans as pull requests, which did not depend on it |
| Small record changes direct on the base, plans through pull requests | The base would still need direct pushes, so it fails "only a merge writes the base" |
| A branch per plan verdict, which the tool gathered onto the mission's branch | It enforced by machinery what the order of the steps already gives: each reviewer forms its view at the submitted commit before it publishes |
| `verdict` committing and pushing the plan review itself, retrying the push | The same, and it put Git back into a command; the reviewer commits and pushes with Git |
| `merge` writing `done` in a last commit on the branch, before the forge merges | See [How `done` is recorded](#how-done-is-recorded) |
| A record-writing command in the base's checkout making a worktree for the change | Implicit worktrees interfered with harness-owned paths. Revised 2026-12-03: routine record changes took 7–8 commands. Only an explicit one-shot `publish` creates and owns a private temporary checkout for the change |

The redesign also removed these from the old tool, as it stood at 0.4.0:

| Removed | Why |
| --- | --- |
| `workflow.yaml` and the workflow crate | The workflows are identical in all five repositories; every edit followed a tool change |
| Evidence records and commands | No gate reads them; the project's own audit rated 57% busywork |
| The light path and base exemptions | `start --new` and `merge --trivial` cover them with one path |
| Issue types, parents, loose ends, validations, decision records | An item either has files to merge or it does not; the rest are labels |
| `bundle`, `migrate`, `doctor`, `prune` | Unused by the skill, one-off, or not yet needed at cutover. Revised 2026-12-03: 6 clean landed branch checkouts and 18 clean detached checkouts accumulated among 88 worktrees, alongside 52 T3 checkouts. Explicit `prune` now previews eligible local resources and removes them only with `--apply` |
| `land` | A check an agent had to remember to run, and whose refusal a pipe once hid; a pre-push hook runs without being remembered and fails the push itself |
| `merge`'s `--push`, `--wait`, `--timeout`, `--sync`, `--check` and `--json` | Pushing follows from the config; the wait for CI has a fixed bound and needs no flag; catching up is `git merge`; what merge would check is in `status` |
| `brief` and `debrief` commands | The Desk shows them; until it has its mission page, a mission is read with `atelier show <mission>` |
| `serve` and the site crate | The human's pages are a product of their own: the Desk at first, now T3 Code's Atelier frontend (see [Site](#site)) |
| The nine `work` views and nine `review` subcommands | `status`, `list`, `review` and `verdict` replace them |
| Strategy files in `docs/strategies/` | A mission's documents live in its directory |
| ADRs | One design record, edited in place, with a list of what was tried and removed |

A lead or a planner lost none of the old tool's nine `work` views; they
became `show`, `list` and `status`:

| Old view | Replaced by |
| --- | --- |
| `work mission <id>` | `show <mission>`: status, lead, Outcome, criteria and Result, items by status with holder and blockers, what is disputed, the rules its commits passed, plan reviews |
| `work missions` | `list`, which heads each open mission's items with its status, whether it is in progress, and its lead; `status` on the base lists the missions in progress |
| `work missions --all` | `list --done` for finished missions and items; `list` heads the open ones, and lists items in no mission |
| `work ready` | `list --startable`, and "Can start now" in `status` on the base |
| `work blocked` | `list --blocked`, which names each blocker that is not done |
| `work human` | `list --needs-human`, and "Waiting on a human" in `status` |
| `work decisions <id>` | Gone with `escalate` and `decide` (see Decisions). What two models disagreed on is in `list --disputed --mission <id>` and `show <mission>`; an old item's Decisions section is in `show <item>` |
| `work active` | `status`, which lists what the caller holds and what other threads hold, read from their branches; `list` shows each started item with its holder |
| `work all` | `list` |
| `work parent <id>` | None: parents are gone, and a mission groups its items |

## Decisions

The human made each of these in conversation on 2026-11-09, except those dated
otherwise. Those dated 2026-11-13 are mission atelier-to83's, made with them
on 2026-11-12 and 2026-11-13; its `design.md` gives the longer reasoning. A
line that names an ADR is a decision of that ADR that still governs,
carried here when the ADRs were deleted on 2026-11-11; Git keeps the ADR.

| Decision | Reason |
| --- | --- |
| Records stay in the working tree of the branch that does the work | It is the tool's core value; a host database would be simpler than any halfway design |
| Status is a stored field | Every stage change is an action by a known role |
| The implementer merges its own approved item | The reviewer is already the unbiased judge; a third agent adds a relay |
| The harness starts agents, by whoever holds the status | T3 Code and Claude Code manage subagents well and change fast |
| Review and readiness were separate facts, until 2026-11-22 | A review says independent agents examined a change, and it still says only that. Ready said an item should start now; it went with "An unstarted item is `open`" below |
| Planning commits went on the base (2026-10-15, atelier-3mjv), until 2026-11-13 | Reversed by "Only a merge writes the base" below |
| The workflow file goes | See Tried and removed |
| No backward compatibility | The design should be the best one, not the nearest one |
| Proof is the configured merge checks plus manual validation with artifacts | Work has no CI; routine receipts were busywork |
| The line count is an indication, not a limit | See Tried and removed |
| The ADRs are replaced by one design record | They carry history that agents read as current |
| The tool is rewritten in full, in a fresh workspace | A gradual rewrite has no benefit once the record layout changes under every command |
| Hooks guard, commands act | A rule in a command applies only when the agent remembers the command |
| The tool gives facts and the skill does the arithmetic: `log` and `list`, and no scorecard command | A fixed report in the binary would change every time the measures do, as the debrief did |
| The gardener is a role, and its needs shape the records now | A bug's cause and a deferred finding's settlement are cheap in the first format and costly to add later |
| A garden run merges on approval, and files its proposals and bugs as ordinary open items (2026-12-24, atelier-6bt0, reversing the rolling `Garden proposals` item and its shared `backlog/garden-proposals` branch of 2026-11-22, atelier-7637) | The rolling item held every proposal until the human answered it, and a planner then turned each answer into an item. An open item is cheaper: anyone may start it, the human drops what they do not want, and no branch is shared |
| Every rule can be skipped on purpose, with a reason | Atelier's rules are not hard blockers, and a bypass should be intended and leave a trace |
| `submit` pushes the branch and opens its pull request where a forge is configured (2026-11-10) | CI then runs during the review; it was nearly all of the wait between approval and merge, a median of 5.5 minutes on 25 items |
| `merge` waits for CI, for up to 9 minutes, with no flag (2026-11-10, reversing "`merge` never waits") | The thread that runs `merge` is almost always a delegated child, which T3 neither lets watch a pull request nor wakes reliably, so "not yet, run me again" left approved items with nobody driving them |
| The human's go-ahead on an item was `ready --by`, until 2026-11-22; a mission has none since 2026-11-13 | A machine account for agents would let GitHub carry it, and their employer's sign-on rules make one too hard to get. Reversed by "An unstarted item is `open`" below |
| Superseded on 2026-12-30 by mission atelier-w6hj, which removed the web app (see Tried and removed). The tracker is for agents and the Desk is for the human: two products sharing a vocabulary and the core, which reads records, computes views and performs actions for both. `atelier` has no site. The Desk is its own binary, `atelier-desk`, and web app, `desk/`, one service per host, outside the `atelier` release (ADR 0032, 2026-11-11) | A page that mirrors the tracker's records asks the human to read records; they need to make a few decisions well, across every repository, at a desk or on a phone |
| The Desk acts only through the core: it calls the same function the command calls, naming the person acting, and gets the result as data. It runs no `atelier` binary, reads no command output and writes no record itself. What it needs that the core lacks is added to the core (ADR 0032) | A server outside the core spent most of its code re-deriving what the core knows, by parsing output and grepping records |
| Records in Git are the only source of truth for work. No check, merge or hook consults the Desk, its database or T3 Code; the guards decide from Git and the records, and from CI for a commit where a forge is configured. Dependence runs one way: `atelier-desk` on the core, never the reverse (ADR 0030, 2026-11-08; ADR 0032) | Records with the code are the reason the tool exists, and a guard that read anything else could disagree with them |
| One SQLite database per host holds only what Git never held, and each kind has one writer: `atelier` writes which thread, model and role ran each command, each command its own row from the environment its session gave it, never through an MCP server; a feed that runs daily, unattended, writes measurements and findings about how work went; the Desk writes what the human has seen. It holds no copy of a record, and agents read it through a command, never from the file (ADR 0030, decision 7; ADR 0032, decision 6) | Nothing else records who ran each command, so models cannot be compared by role; a copy of a record would be a second truth |
| Live pages read three things: records through the core, T3 Code through its MCP server with a scoped token, and the database. Nothing reads T3 Code's own database for a live page. Only the feed reads anything else, such as transcripts, through one adapter per source, and what it stores says where it came from. Conversations stay in T3 Code: the Desk starts a session and links to it, and is not a chat client (ADR 0032, decisions 7 and 8) | T3 Code gives a process outside a thread a supported way in through its MCP server; its own database is not an interface, and a stored measurement must say where it came from to be trusted |
| A forge carries branches and reports CI; review stays in the repository. No forge state feeds a check but a CI result for a commit, and pull request reviews, comments and issues are not read. GitHub is the one forge, run through `gh` and `git` with their own credentials, and another is added only when a repository moves to one (ADR 0031, 2026-11-08) | The routine of push, pull request, CI and merge was run by hand on every change; reviews and findings must stay records the guards can read from Git |
| Output is dense Markdown for every reader, with no JSON or YAML mode for agents. An agent piping a command's output through `head`, `grep` or `sed` shows a missing view, which is filed rather than met with a machine format (ADR 0022, 2026-10-17). `atelier snapshot` prints JSON alone, and is not such a mode: its reader is a program on another machine, without the repository, as `status --json` is for a harness extension (2026-12-31, atelier-vkxn) | Agents read Markdown, labels and symbols fluently; a second format is a second interface to keep true |
| Repository instructions live in `AGENTS.md`, which a harness loads, and Claude Code repositories import it with `@AGENTS.md` in `CLAUDE.md`. Commands print state and the next command, not instructions an agent has already loaded (ADR 0022) | A `CLAUDE.md` without the import once kept `AGENTS.md` from loading, and static text in output is read on every call |
| Agents are sent to the guides by one short instruction in their host's global instructions or a repository's `AGENTS.md`, and there is no installed skill (2026-12-26, atelier-z3ka, replacing the skill of ADR 0029). The instruction also says to start a fresh agent for each handoff Atelier assigns to another thread, which Codex accepts from an `AGENTS.md`. Eval arms that compare the old skill stage it from history with `--ref`, and the cutover kit runs from a commit that still holds it | The skill was a second copy of guidance the tool now prints, was loaded by every role, and changed for every client on a host when one checkout moved. With no skill, a scratch task, a mission with a disputed finding and a Codex handoff each found their guides |
| The build embeds its guidance from `ts/packages/workflow/guidance/`, not from the skill, and each of five roles is a perspective apart from the procedure that holds its tracked steps (2026-12-26, atelier-9lf6, mission atelier-crnm). `status` and the commands name a seat's role and its one procedure. A reviewer is sent to `procedure/review` alone, the text the evals tested, with `role/reviewer` on demand. | An agent on untracked work got steps it could not follow, and a tracked one read its priorities and its commands as one long text. The current text was moved, not rewritten, because no comparison yet shows that new prose helps, and the one passage tried beside the reviewer's scales cost it half the known defects it had found |
| A project replaces a bundled role or standard only by naming its address in `guidance.replace` in the base's `atelier.ts` (`replace` in `.atelier/workflow.toml` until atelier-sabl); without that, its text is added, as before (2026-12-26, atelier-xusp, mission atelier-crnm). A procedure cannot be replaced. Where `--workflow` selects a workflow without the address, the replacement and its text are left out and the read says so; where nothing outside the branches names the base, `guide` gives the bundled documents alone. A wrong `replace` fails `guide` and is said by `status`, and does not stop `merge` | The owner asked for "a way for projects to override if they really want to". A list in the policy makes a build that does not know it refuse, where a marker in the Markdown would be printed as prose. Every bundled procedure names tracker commands, and `procedure/review` holds the scales a reviewer judges by, so one rule by kind keeps the rules of tracked work and needs no list to maintain. A branch can name itself the base in a clone that names none, so it must not take guidance away there. `merge` reads the policy from the base, so if it judged `replace` a lost file would block the item that restores it |
| A mission's success criteria are optional, and any criterion must be something the mission's own work can make true and an agent can check when it closes. Work that waits on calendar time, outside adoption or a measurement after shipping is its own item outside the mission (ADR 0024, 2026-11-04) | Criteria that restated items or waited on events stalled missions, and each stall asked the human the same question again |
| A new rule or record kind names the kind of defect it would have caught in real agent sessions, and a rule that only patches another rule's edge case is a reason to remove the first rule (ADR 0028, 2026-11-07) | When qualities conflict, fewer concepts win over finer guarantees; a rule added for another rule's edge case is how the old machinery grew |
| One installed binary serves every repository on a host, so a later change to the record format keeps reading the old form until every repository on the host has moved. The redesign's change of layout was the one exception, made by converting every repository at once (ADR 0028) | A format change that one repository has not taken stops the binary there |
| Only a merge writes the base (2026-11-13, atelier-to83) | A protected branch refuses anything else, and most repositories protect theirs; requiring the opposite would be backwards. Content (the plan, findings, the Report) is written, reviewed and tied to code at a commit; coordination state (who holds what, what is in flight) is derived from the base and the named branches, not committed to the base, which is what made `.atelier/` behave like a database |
| Branch names are `<item-id>`, `<mission-id>` and `backlog/<slug>`, with one optional prefix in the policy that applies to all three (2026-11-13) | The names are the index where there is no forge, the claim, and the line between published work and scratch. One prefix covers a host's own naming rule; a free pattern could not be read back into an ID |
| Four workflow commands act on Git (2026-12-03, revising “Three commands act on Git” of 2026-11-13) | Publishing a routine `lead`, `set`, `drop` or `close` took 7–8 commands. Explicit `publish` commits records on a backlog branch and uses the same protected-base merge path. Ordinary record writers still stop at the file. Of 45 merged local branches in the audit, 33 belonged to T3. Cleanup requires positive Atelier landing evidence. [Mission decisions](../.atelier/missions/atelier-wrwr/decisions.md) |
| Item updates land with any merging Atelier branch. New checklists use `## Ready for review` (2026-12-10, mission atelier-kdnh) | A separate backlog branch interrupted item updates during implementation. The earlier `## Done when` heading led authors to require review and merge before they could submit. The checklist now names the point when its conditions must hold. Existing records keep their heading. [Mission decisions](../.atelier/missions/atelier-kdnh/decisions.md) |
| A branch merges on what it contains (2026-11-13) | Code needs an independent review; a proposal needs two verdicts and answered findings, an amendment one verdict and its answers; records alone need `atelier check`. A records branch may change only paths under `.atelier/`. A plan is compared by section of `mission.md`, not by file, and until it has merged its items are part of it |
| The trunk, not an integration branch (2026-11-13) | Each item merges to the base on its own and leaves it working, so a mission half done on the base is an accurate picture |
| A mission's stored status is `open`, `done` or `dropped` (2026-11-13) | Proposed is never stored: it is `open` read from a branch that has not merged. A mission dropped on its branch is dropped, and `merge` refuses it. An open mission on the base is agreed and may be led and closed. An old record's `ready` reads as `open`, and an old `draft` reads as proposed until the rollout moves it to a branch or its plan merges |
| A mission records its planners (2026-11-13) | `start --mission` binds the calling thread, as `start` binds an implementer, and a later thread takes the plan over by `submit`. It is how `merge` knows a plan review is independent |
| A review is a file the reviewer commits (2026-11-13) | `review` creates the file for the commit the checkout is at and prints the brief; `verdict` writes the verdict into it; the reviewer commits and, for a plan, pushes to the branch it reviewed. Blind means a reviewer forms its view without the other's, and each starts in its own checkout at the submitted commit. A reviewer who goes looking, with `show` or a fetch, can read the other's verdict; that is accepted on the human's direction of 2026-11-13, because the tool's checks are nudges for trusted agents, and hiding it cost a rule in three commands. Plan review 7-dkmp of atelier-to83 kept a finding against this, and it stands as a recorded disagreement |
| A started item's branch is pushed at `start` where a remote is configured (2026-11-13) | That push is the claim across clones. The loser is refused, told the holder, and its local branch removed, so nothing in that clone shows the item as held there; a later `start` there is a take-over. With no remote the local ref is the claim |
| Stopping a mission is dropping it, and a drop counts once published (2026-11-13) | `drop` writes the record and stops nothing until it is merged, for an agreed mission by the record-only path, or pushed with its pull request closed, for a proposed plan. `status` and `show` say when a drop is not yet published, and the Desk's stop carries it through. From then `start`, a take-over and an item's `merge` refuse, naming the stop |
| A started item is dropped on one backlog branch (2026-11-22, atelier-gqtw), reversing "dropped on its own branch" of 2026-11-13 | That took two branches and two merges' worth of ceremony for one line. A `dropped` record on the base already wins over any unmerged branch, so the base's copy alone stops the work. A drop on the item's own branch still works, and its base copy still follows by the record-only path. A drop of an item already merged is refused |
| `merge` deletes the branch it merged (2026-11-22, atelier-gqtw) | Nothing did, and this repository had 285 merged local and 266 merged remote branches. The human approved deleting remote branches for `merge` alone, under a lease on the merged commit; by hand it still needs their word. The branch had also stopped a stale clone from restarting merged work, so `start` and `submit` now read the remote's base, and planning refuses the detached HEAD a merge leaves |
| A mission has no draft status (2026-11-13) | A plan on its branch is a draft by where it is. An idea for a mission is an open item on the base, so the base stays the one list of what might be done and branches stay short-lived |
| A mission has no go-ahead (2026-11-13; reversed 2026-12-12 and restored 2026-12-24) | It protected direction, and direction is given when the mission starts, in a conversation with the human or a proposal they agreed; the Why says which. The plan reviews do the checking, and found nine problems in atelier-g961 that neither they nor the planner had seen. They keep a veto at any time, made real by the Desk telling them when a plan is proposed and when it merges |
| Nothing waits for a person to approve it (2026-12-24, atelier-6bt0, the human's decision). A change ships once agents have reviewed it and its checks pass, and the answer to a mistake is a revert. An agent asks first only before a step a revert cannot undo: lost data, money spent, credentials, or anything sent outside. `needs-human` marks such a step, one only a person can do, or work the human set aside. `atelier authorize`, the plan's recorded go-ahead, the Desk's form for it and the rules only the human could pass are gone; a plan merges on two round-1 verdicts and its planner's answers. Do not bring back an approval step under another name: a test fails when a reviewed plan does not merge with no human step, and another when the served guidance asks for one | A go-ahead for plans was removed on 2026-11-13 and came back on 2026-12-12 with the replacement (atelier-lbf7), because principle 2 said the human "authorizes each commitment" and the lead built what the principle said. Of 14 go-aheads one relay thread recorded in four days, all quoted the same sentence, so the gate recorded a formality and stopped work for it. Planning stays a conversation with the human, who can redirect or stop a mission at any time |
| A branch may drop a component's merge checks by deleting, moving or renaming it, as shipped (2026-12-24, atelier-w3cd) | The merge, its commit and the review brief all say which checks did not run, and a reviewer reads them. A revert restores the component and its checks. Refusing the merge would add a gate for a case nobody has hit |
| Required round-1 plan review, optional later rounds (2026-12-03, revising the 2026-11-13 approval gate and the 2026-11-22 split-round stop) | All 14 multi-round missions had a request for changes in round 1. The 38 later rounds cost 70 reviews and found 47 new fix-now findings. Two completed independent verdicts and explicit planner answers preserve scrutiny. Later reviews remain available when a second look warrants the cost. An agreed plan's amendment needs one independent verdict and finding answers. |
| An unstarted item is `open`, with no draft, no ready and no `ready` command (2026-11-22, atelier-v06d, mission atelier-dh7a, the human's decision of 2026-11-19, reversing "Items keep `draft` and `ready`" of 2026-11-13) | An item needs no approval to exist, as in any issue tracker: the judgment is made when someone picks the work up, and nothing starts an open item unasked. The two statuses were kept so a lead could hold later items back as drafts, and leads did not: all nine items of atelier-osel were readied in one commit the moment the plan merged, a gardener readied its own run, and `ready` checked nothing about the item (atelier-k55o). Not started is what the lack of a started status already says. `blocked_by` holds work back. Two things are given up, and the human chose both: the Desk's split of loose items into next and later, and the gardener's time waiting to start |
| `new` files on whatever branch `start` gave the thread, an item's included, and that makes no approval stale (2026-11-22, atelier-u6oy, mission atelier-dh7a, reversing "`new` belongs on a backlog or mission branch"). Only adding an open item's record is exempt; `set`, `drop`, `close` and settling a finding are as before. Dropping that branch's item names what was filed there and carries none | An agent that saw a problem outside its item had to make, submit and merge a second branch to record one sentence, so it mostly did not. An added record changes nothing a review judged, while a changed one can. `drop` names rather than carries because the branch's items may have gone with the work, and naming writes nothing the dropping thread did not choose |
| `lead` stays a field on the mission, as attribution (2026-11-13) | The Desk shows who leads. It reaches the base by the record-only path once per mission. It is not a lock, and a second lead loses at merge |
| `escalate` and `decide` are removed (2026-11-13, atelier-xbog) | They served two jobs. Advice needs no record: the implementer asks the thread that started it, as Claude's advisor tool lets a working model ask a stronger one and carry on. A disputed finding already has a path: a rebuttal in Responses, settled by a fresh reviewer. Nothing has used either command since the cutover |
| A disagreement is found, not enforced (2026-11-13) | The records hold it already: a `rebutted` Response with the next round's `Now: kept` or `Now: withdrawn`, and a plan-review round whose reviewers differ. `list --disputed` prints them, `show <mission>` gives a lead its mission's, and the gardener reads them first. Nothing blocks on them. Until 2026-11-18 a lead stepped in only by moving the disputed work out of the item's Scope into an item of its own; since then it settles a dispute either way, under "A lead is in charge of its mission". The split-round stop introduced in atelier-h6ij was removed in atelier-wrwr |
| A lead's notes are ordinary record changes (2026-11-13) | Two or three per mission, in `notes.md`, through the record-only path |
| Record-only merges skip Atelier's workflow wait (2026-12-03, revising the 2026-11-13 minute-long fast path) | Record-only backlog branches waited about 40–90 seconds for GitHub Actions, even though local `atelier check` validates the merged tree. Forge protection still governs the PR. Item branches can reuse ancestor CI across changes confined to item and mission records. |
| With a forge, a merge finishes as the forge's merge of the pull request (2026-11-13) | So it works on a protected base and with human reviewers, where `merge` stops with status 3 until they approve. With no forge, `merge` moves the base locally |
| A merged item is done; nothing writes `done` at the merge (2026-11-13) | A started item's record reaches the base only through its own merge, so its base copy in a started status means merged. Chosen in atelier-ogpg, under the Authority atelier-to83 gives its lead, over a last commit setting `done`; see [How `done` is recorded](#how-done-is-recorded) |
| A record-writing command refuses in the base's own checkout, and `start` there makes the branch without switching (2026-11-13) | Files written there could be committed nowhere and would block other threads; see [The base's own checkout](#the-bases-own-checkout) |
| `ready.at` and `created_at` are read from Git (2026-11-13) | The commit holds the time, and `atelier log` already reads times there. The decision proposed dropping both. The shipped mission record omits `ready` on write and retains `created_at` |
| An action's doing moves from the command's file into the core when a second caller needs it, and not before (2026-11-14, atelier-dy62) | Code with one caller is plainest beside it. A mission's `drop`, and `ready` until it was removed, moved when the Desk needed them, and the forge code moved because the Desk calls it (atelier-x5al). `submit` and `merge` stay in `atelier-cli` until a second caller needs them; nothing else has a second caller |
| A new crate is made when a second program needs part of the core without the rest. Until then, a module (2026-11-14, atelier-dy62) | The core was three crates for about 8,000 lines that nothing used apart. The split put same-named files in different crates, which agents guessed wrong, and left helpers out of reach of the crate below |
| Superseded by atelier-ddsy (desktop integration moved to spadaval/t3code). The T3 Code extension lives in this repository, under `t3-extension/`, outside the `atelier` release, as the Desk is (ADR 0032). `atelier` still has no Node step in its build or release (2026-11-16, atelier-n4g7) | It talks to the Desk over the Desk's host contract, and every change to it so far also changed the Desk, so one item and one review should cover both sides |
| Superseded by atelier-ddsy (desktop integration moved to spadaval/t3code). The T3 Code extension is released on its own tags, `t3-extension-v<version>`, as a bundle of its files and installer with a checksum. The release builds no Rust and runs no test: it publishes only when CI passed, with the extension's job, on the last merge at or before the tag that changed what that job tests. It is never the repository's latest release, and `dist` runs `atelier`'s release only for `v*` tags (`tag-namespace`, so its workflow is `v-release.yml`) (2026-11-16, atelier-451s) | The extension changes more often than `atelier`, and a device should download five script files without a clone of a Rust project. CI already tested the commit, so the release trusts that run instead of repeating it |
| A later round's brief says what the round is for: how many rounds have reviewed the whole change, that this round checks the earlier findings and what changed since, with that diff before the whole change's, and that a new finding in code that did not change blocks only if the work would come out wrong without it (2026-11-19, atelier-d73k, mission atelier-8az0) | Until then round 4's brief repeated round 1's instruction word for word. In a survey of 143 Sol reviews on 2026-11-18, the share of findings that were critical or important fell from 75% in round 1 to 39% from round 3 on, and 18 findings were another case of a gap already reported on the item; atelier-v958 took eight rounds. The whole change's diff stays, since seven of the 18 findings from round 3 on were still important. Two round-2 cases ran with the brief before and after, 80 Sol reviews ([results](../evals/agent-factory/results/2026-11-19-later-round-brief.md)): a cosmetic flaw in unchanged code blocked in none with either brief, and a defect there blocked in all with both, so the planted flaws showed no narrowing and no hiding. With the new brief no review reported a crash in the last week of year 9999 in changed code, which 12 of 40 had reported with the old one |
| Item review reaches the lead when round 3 or later asks for changes (2026-11-22, atelier-h6ij). The same decision originally stopped plan review after two split rounds. The 2026-12-03 decision removed that stop. | atelier-to83 took seven plan rounds and atelier-kw8u four and a skip. Reviewers often split. A later plan review now checks the diff and carried findings on request. The item's lead can still rule to fix. |
| A lead is in charge of its mission (2026-11-18, atelier-mtzj). The process is its default: it does itself what needs no review, sends the rest to an implementer, and has each change reviewed by a thread that did not write it. It may depart from any of that, a review included, by giving its reason with `ATELIER_SKIP`, and never silently. It settles a dispute between an implementer and a reviewer either way and records the ruling, and it may drop an item or the mission when the work turns out much harder than planned, saying in the Result what was not done. It may not do more or other than the plan asks. An implementer passes no rule on its own work, and takes a kept finding it cannot fix to the lead | The human said on 2026-11-18 that a lead is responsible for finishing its mission and may do more or less anything to get there. Atelier is the one with the clipboard: it notes everything down and complains about process, and it is not in charge. Three things keep a lead in check: the process its instructions give it, a stated reason for every departure, and knowing the record will be read. That reaches as far as merging a change nobody reviewed, said out loud. They chose to try this and restrict it later if leads push bad code through. The skill had said the opposite, "You write no code" and a disputed finding "is not yours to settle", and sent a kept finding back to be fixed even where the fix broke a Done when line, which left an item that could never merge |
| On work in no mission, the thread holding it passes rules in the lead's place, with a reason, and is recorded as the one who did (2026-12-24, atelier-i72a). It decides for itself and gives its own reason (atelier-6bt0). Rules of a mission's work are not its to pass | The Bun build allowed only the human there (atelier-6tem), because the tool cannot name the thread that started an implementer. So an agent the human had just told to merge was refused, and its one way through was `--thread human`, which records the human as the one who acted. A record of the thread and the ruling is truer than that, and the human approved this on 2026-12-24 |
| An implementer may answer a fix-now finding `not built: <reason>`, which takes it straight to the mission's lead, and `merge` holds the item until the lead rules (2026-11-19, atelier-hlsw). A wrong finding is still rebutted, and one that does not block may be left with a basic reason. No command comes back: the lead's ruling to merge without it is the reason that passes `merge`'s rule, and to have it built the lead tells the implementer | The human's design of 2026-11-18, first tried with `escalate` and `decide` (f684caa15, 2026-11-08), which were removed as unused. The new evidence that design asked for: a survey of every Sol review since the cutover found 27 of 117 fix-now findings useful or nit, all 27 built and none rebutted. In atelier-zwh1's case run on 2026-11-19, ten runs a cell from two commits that differ in this change alone (`7a73e7b4b`, `af618c727`), Opus implementers in `house` built the finding not worth building in 6 of 10 runs before and 0 of 10 after. Sol built it in none either way, but before it rebutted it with a fact that did not refute it, and the next reviewer deferred it, so the lead was never asked; after, all twenty runs in both setups answered it `not built` and stopped for the lead. The real defect was fixed in all 40 ([results](../evals/agent-factory/results/2026-11-19-say-no.md)) |
| A later code-review round checks the commits since the last round and the carried findings, not the whole change again; a plan's brief says a plan review is about outcomes and defers findings about mechanisms; an item's brief carries its mission's Outcome for `Shrink:` (2026-11-27, atelier-qut2, mission atelier-oqsz) | In `hub-v2-bg14`'s records round 1 of 11 items took a median 15 minutes and found 27 new fix-now findings; round 2 of 10 took the same median 15 minutes and found 6 new findings, none fix now. This mission's own plan, written as outcomes, drew 4 findings in two rounds, all about outcomes, where `atelier-ww7w`'s plan drew 45 in five, most about mechanisms (`missions/atelier-oqsz/notes.md`). The whole change's diff stays in a later brief, since the 2026-11-19 survey found 7 of 18 findings from round 3 on still important and a planted defect in unchanged code blocked in every run; no eval has run the new later-round text |
| An item's reviewer may approve on conditions, `verdict conditional`, and the implementer then merges without a second round once each condition is answered `fixed in <commit>`, naming a commit after the verdict commit, and CI passes on the head. Item approvals no longer go stale on code or base changes; only a change to the item's Goal, Done when or Scope since approval, or an unticked Done when line, holds the merge. What changed since approval is listed by `merge`, `show` and the Desk, and holds nothing (2026-12-03, the human's decision, mission atelier-m17y: atelier-ds10, atelier-8y7q, atelier-t7ry) | Of 24 items whose round 2 followed a single fix-now finding, 22 were fixed cleanly at the first try, and no post-approval re-review of 18 caught a bug; a round 2 takes about 15 minutes at the median. The binary adds no status and no fourth recommendation, and caps neither findings nor diff size: when to choose `conditional` is in the item review brief, as a checkability test (each fix has one specified outcome the reviewer would accept without reading it, shown by the diff or a check `merge` runs; a `Critical:` finding or a fix that edits the requirements takes `changes`), not in `roles/reviewer.md`. A plan review cannot approve on conditions. The conditions are anchored to the verdict commit so editing the review file afterwards removes none, and a rebutted condition goes to a fresh reviewer through `submit`. Its calibration in live evals is atelier-f2ii's |
| Superseded on 2026-12-30 by mission atelier-a7yt, below. A repository's parts are components, each described by an `atelier-component.toml` at its directory's root, with its prose in Markdown files the descriptor names. Its checks and standards apply only when `.atelier/config.toml` sets `components = true`; `check`, the pre-commit hook and `merge` validate descriptors either way (2026-12-08, the human's decision after a `/shape` pass, mission atelier-8sic) | All six active repositories on this host are several parts in one, and their only merge checks were one flat list: three ran none, two ran full suites on doc edits, and this one routed CI with its own script. A file in the directory moves with `git mv` and is found by whoever edits that code, and TOML is what `config.toml` already is. The opt-in key is what makes 0.10.0, which reads the config strictly, refuse loudly instead of merging without the component checks, on a host or a pinned CI that has not upgraded |
| "Descriptor" here has meant the component's declaration in `atelier.ts` since atelier-sff0, where any edit to the policy runs every check. Merge checks are chosen by matching the changed paths, `git diff --no-renames` from the base tip to the merged tree, against each component's directory and `watch` globs, narrowed per check by `paths`, with every check run when `config.toml` changes and every check of a component when its descriptor does. For a component the merged tree holds under the same name in the same directory, the base tip's descriptor decides. A component the branch moves or renames runs its merged-tree descriptor's checks, and one it deletes runs none; where a base component's name is gone, `status`, `merge` and the merge commit report its checks as not run, and the review brief's policy-edit line lists the descriptor change for the reviewer. A diff that fails refuses (2026-12-08, mission atelier-8sic) | A dependency graph would copy what Bazel and Turborepo already do. Paths cover the cross-cutting files real repositories have, such as a lockfile or generated API types. The base tip deciding keeps a branch from loosening a component's checks by editing its descriptor in place, as it already cannot loosen `config.toml`'s. It cannot decide for a moved, renamed or deleted component, because the base's descriptor names a directory that may no longer exist in the merged tree, so that case is made visible instead of prevented |
| Component standards reach the reviewer as a section of the brief, and add no gate: no second reviewer, and no ban on `merge --trivial` or `verdict conditional`, per component (2026-12-08, the human's decision, mission atelier-8sic) | What a reviewer looks for is where the value is, in both directions: a threat model on a public API, and no hardening findings on a prototype. Across 992 items in six repositories, review caught about 300 defects, `--trivial` was used twice and conditional approval caused no traced escape, so a gate would add a multi-reviewer state machine for little. Revisit if `caused_by` audits show escapes from single reviews of high-risk components despite their standards. How to weigh the standards is said in that section of the brief the CLI prints, next to the standards themselves, and not in `roles/reviewer.md`, which holds decision scales and takes a review passage only with eval evidence (`docs/product/agent-factory.md`), as when to approve on conditions is said in the brief. The `component-standards` eval case exists so that a later run with and without a reviewer-role passage can show whether one would help |
| The file cache went with the scan (atelier-sff0): what an `atelier.ts` declares is kept in the running process alone. Components are cached only as an untracked file in the Git directory, keyed by tree; nothing a merge check builds is cached, and there is no committed index (2026-12-08, the human's decision, mission atelier-8sic) | A tree key cannot go stale and the file cannot conflict. Build caching would make Atelier a build tool, with invalidation across lockfiles, generated files and toolchains; fresh JavaScript installs on this host took 0.19 to 1.9 seconds from the package manager's own cache. Revisit if a large compiled repository shows merge checkouts' builds dominate merges and toolchain caches cannot help |
| What an item touched is derived from its diff, in `affected`, `show` and `log --component`; items and missions get no `components:` field (2026-12-08, the human's decision, mission atelier-8sic) | 59% to 87% of merged items across the tracked repositories touch several top-level areas, labels already carry themes, and the diff is the ground truth with no filing ceremony. Revisit when a backlog of more than about 100 open items needs filtering by component before any code exists |
| A component is its name when deciding whose standards a brief shows, and its name and directory when deciding what an approval covered; coverage is read where the reviewed commit forked from the base (2026-12-08, the lead's rulings A to C, atelier-s74c) | Three review rounds of atelier-s74c found bugs that all came from one unstated rule, what makes a component the same across the base tip, the fork point, the reviewed commit and the head. Ruling once replaced patching each reproduction |
| Components are declared in `atelier.ts`, there or in files it imports, and declaring one is all it takes to have them. The tool scans for no file, and there is no switch (2026-12-30, mission atelier-a7yt, atelier-sff0). To learn what a branch declares its own `atelier.ts` is run, only where it differs from the base's, by one function (`declaredIn`) | The project's policy is one typed value, so a component gets the same checking, imports and shared constants as the rest of it, and a second format and its scan are gone. The cost is that `status`, `affected`, `review`, the hook and `merge` run a differing branch's file with the rights of whoever asks, which `docs/product.md` says under trusting a clone. Keeping it behind one function means a way of reading the data without running it would replace that function and touch no caller |
| A project's `review`, `plan` and `validate` handlers are functions in `atelier.ts`, and each runs in the child process that loads that file, with the task and the answer passed as JSON (2026-12-31, mission atelier-a7yt, atelier-sabl). `runHandler` takes a project with its commit and refuses one that is not the base's tip | One loader and one trust decision cover everything a repository can make the tool run, and a handler may import a file of the repository. A function cannot leave the child, so the child calls it: a handler that hangs or exits ends as a refusal, and no command or server holds repository code. The cost is a second start of about 90 ms for `brief`, `review`, `validate` and a merge, only where the project has the handler, and that a handler finds no checkout around it. What a branch declares has no commit, so it cannot be passed by mistake; where the branch's files are the base's, what it declares is the base's own project, commit included. An answer counts only when the child then exits 0 and it has the shape asked for, so code that fails after answering is a refusal |
| An `ATELIER_SKIP` reason names a check by one left-to-right read: at the start or after a space, quote or backtick, the longest identity followed by a colon and a space or the end. `true:flaky`, which 0.10.0 read as naming `true`, names nothing (2026-12-08, the lead's ruling, atelier-wtdg) | Judging each identity against the reason on its own could not be made unambiguous once identities nest, as `desk` and `desk:tests` do: two review rounds found a reason that excused two checks, and an identity that could not be named at all |
| The replacement is built as `atelier` and `atelier-desk`, and `v*` tags release it, for Linux and macOS, from `ts/scripts/build.ts` in place of cargo-dist's Rust archives (2026-12-12, atelier-43ls) | The hooks, the Desk's service and the clients already call those names. One build file serves `bun run build`, the install command and the release, so what is tested is what ships. The install command takes no default prefix, so building and installing never touches a host's Rust tool, which stays until a human installs the new one (atelier-en75). Where the Rust tool's commands differ, the new one accepts the old form when it means the same and otherwise refuses it naming the replacement, so an agent following the 0.10.0 skill is never silently misled |
| The Rust workspace, its CI job and its build of a baseline for parity tests are removed once the replacement does what it did; the replacement's parity test reads the Rust tool's recorded answers, and the comparisons that need a live Rust tool run only by hand (2026-12-12, atelier-zsqd) | One implementation, as the mission decided. Git history keeps the workspace at 694df136d, and `ts/parity/README.md` records what each comparison showed, so the evidence stays readable without a Rust build. Rollback is by reverting the merge |
| The Desk's server is `atelier-server`, in its executable, unit and directories, and `atelier-desk` is only the name a host rolls back to (2026-12-26, the human's decision, mission atelier-5t88: atelier-uhu3) | The web app in `desk/` is being retired and its server stays, as the backend T3 Code's frontend reads. The port, the configuration keys, the routes and the `x-atelier-desk` header keep their names, because clients and copied configurations depend on them. The two units conflict instead of one replacing the other, and the installer leaves everything of the old one in place, so going back is two commands and needs no build. The header went on 2026-12-30 with the routes that asked for it (atelier-ey7h) |
| `atelier-server` is a component of its own, inside `atelier-ts`, and the brief names every document a component declares, those in `docs` with their kind (2026-12-31, mission atelier-a7yt, atelier-21lk) | A reviewer of the server is told of the threat model, and one of the command is not. The brief listed `review.docs` alone, so a threat model declared in `docs` was checked and reported on and shown to no reviewer, unless its repository knew to list it twice. It watches three files of the rest that its threat model rests on: which clone is trusted (`trust.ts`), which commit is the base (`base.ts`) and the build's flags (`ts/scripts/build.ts`). Any other change to core does not name the threat model: watching all of it would name it on much of the command's work |
| `atelier-server` keeps follow-up cards in one SQLite database under its data directory, through `bun:sqlite`, and nothing else of its own that must last (2026-12-26, the human's decision, mission atelier-5t88: atelier-t3ky) | T3 Code's frontend read missions from this server and cards from another one. The cache directory may be cleared, so `data` inside it is refused. Timestamps are stored as the text they arrived as, because the cards moving in are checked against their export character for character, and `Date` would drop their microseconds and offset; so cards are ordered in code, not in SQL. A database that does not open costs only the cards, since the frontend reads missions from this server all day. Backups are taken in-process, so there is no timer to install or forget, and a restore is a copy by hand that a test runs as the document gives it |
| `atelier-server` starts a command that sends a repository's snapshot when its refs differ from those last sent, and sends nothing itself (2026-12-31, the planners' decision, mission atelier-94jg: atelier-u50w) | Work in review and proposed plans are on branches, so sending from `atelier merge` would report them late or never, and four of the six repositories it was built for have no CI. The server already fetches them on a timer. The receiver's credential opens more than one route, so it stays in the sender, `atelier snapshot --send`, whose file is outside every repository. Comparing with the last successful send covers a failed send, a change during a send and a restart, with no timer or stored state of its own |
| The follow-up card routes answer only on a loopback listener and only to a bearer token from a `0600` file, which the server makes and never replaces; an unusable file or database costs only those routes (2026-12-26, the human's decision for loopback and the token, mission atelier-5t88: atelier-tho0) | They are the first routes a web page's tunnel can write through, and the tunnel arrives as an ordinary loopback connection, so loopback alone proves nothing about the caller. On another listener they are an unknown route, so nothing there says they exist. Paths, bodies and error codes are Life on Rails's, which T3 Code's frontend was written against, so it changes only a port and a token file |
| Projects may opt into typed per-item-type workflows in `atelier.ts` using `@atelier/workflows`, durable `.atelier/work/` YAML+Markdown records, and `atelier eval` loaded strictly from the trusted accepted base; ordinary v3 records and commands stay untouched, and an operations layer and engineering adoption are deferred (2026-12-14, the human's decision at atelier-75lp, mission atelier-ghx8: atelier-dz9w, atelier-8kyf, atelier-zhpk) | Trials across six domains (`ts/trials/`, preserved as experiments) showed fixed engineering stages could not express editorial consultation or specialist replies without workarounds, while a separate operations registry and write-policy table added ceremony (+305 author lines). Typed first-class states, simple boolean predicates, plain exported TypeScript functions, and independent sequential writes keep each workflow readable end-to-end (`ts/examples/README.md`) without risking mixed v3/new writers or forcing host upgrades |

Three points of the design went beyond what they had confirmed when it was
written, and were put to them with it:

- **One cutover per host.** They agreed to convert repositories one at a time
  with the binary reading both layouts. The skill is installed once per host,
  so the process would change for every repository at once anyway, and
  reading both layouts would keep the old code alive through the whole build.
- **The conversion commits are pushed directly.** Neither tool can gate the
  commit that replaces one record layout with the other: the old one cannot
  read what it produces, and the new one cannot read what it starts from.
  They are a reviewed script's output, checked mechanically.
- **Deferred findings create no items.** They agreed that a deferred finding
  becomes a draft item at merge. This design leaves it in its review file
  and lists it with `list --deferred`, because the backlog already holds four
  piles of such items that nobody reads.

## Open questions

None of these changes the shape of the work. Each is settled by the item that
reaches it.

- Whether T3's pull request watch wakes a thread when a repository marks no
  check as required.
- Where video artifacts go when a project needs them.
