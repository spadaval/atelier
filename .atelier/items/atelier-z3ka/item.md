---
schema: atelier.item
schema_version: 3
id: atelier-z3ka
title: Retire the installed Agent Factory skill without losing any readers
status: approved
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-9lf6
implementers:
- thread:delegated-task:command%3Amcp%3Abc92a832-32a1-4273-936a-52622111bf6d%3Adelegate-task%3A40ec96cc-822c-4491-a3df-37daf1c33889
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:25:12.246Z
---

## Goal

An agent can start work with one short discovery instruction and no
installed Agent Factory skill. Keep every affected reader able to find
the guidance it needs, including people working outside an Atelier project.

## Ready for review

After atelier-9lf6, the lead enumerates active installations and readers
and installs the release containing the split. Demonstrate the command,
migration and undo on the maintained home setup. Run a fresh scratch
task, a configured engineering handoff and a non-engineering feedback
task. Record the starting prompt and guide reads without private content.
Reproduce the Codex setup in atelier-5zmb. Put the explicit request to
start fresh agents for assigned handoffs in the applicable AGENTS.md.
Show a Codex agent starting the reviewer named by submit without asking
in the `sol` setup on a no-skill `loop` fixture with that instruction.
Keep the original fixture as a control. Record the result against
atelier-5zmb.
Keep the pinned bridge if the handoff cannot be demonstrated.

- [x] Every reader of the installed skill on the maintained host is listed,
  with private locations kept out of the repository, and hosts that were
  not exercised are named as such.
- [x] The build that contains the split is installed there, its CLI and its
  server are checked by behaviour, and the pair it replaced is saved.
- [x] With no skill, a scratch task outside any repository finds its role
  guide and starts no tracked work.
- [x] With no skill, a configured project's lead takes an item through an
  implementer and an independent reviewer, and a disputed finding reaches a
  fresh reviewer.
- [x] With no skill, a caller who is not doing engineering checks feedback
  against the facts before acting on it.
- [x] In the `sol` setup, a Codex agent on the `loop` fixture with the
  handoff sentence in `AGENTS.md` starts the reviewer that `submit` names
  without asking. The original fixture ran as the control, and
  atelier-5zmb records the result.
- [x] The skill is unlinked from every client on the host, a fresh ordinary
  session finds the scratch and tracked guides, and the rollback was run
  once and undone.
- [x] Each sibling project that names the skill is changed through its own
  workflow, or its state is reported.
- [x] `skills/agent-factory/` is gone, with its readers in the tests, CI,
  evals and documents. Historical eval arms run from `--ref`, the cutover
  kit names a revision that has the skill, and a build from the tree serves
  every guide.

## Scope

Update active references, installation docs and global discovery in their
own homes. Coordinate changes in other repositories through their own
workflows. Preserve personal and project rules for their original audience.
After verifying the live switch, remove `skills/agent-factory/` from
the repository with the remaining test and CI consumers listed in
architecture.md. Keep the previous pair available for rollback. Report
unreachable hosts explicitly. Work-host conversion stays with atelier-7w9s.

## Report

The Agent Factory skill is unlinked on the maintained host and deleted here.
Agents with no skill found and read their guides in all six live runs.
The owner's global instructions on the host now carry the instruction, which
the lead added after those runs. No live run has used it from there: runs 4
to 6 were given the same text another way (below).

### Readers

On the maintained host, three clients (Claude Code, Codex and Gemini) loaded
the skill through links to one shared link, which led to a pinned snapshot.
No hook, timer, service configuration or Pi extension names it. The server's
planning prompt already names `atelier guide role/planner`. T3 Code's
scheduled tasks were listed for this project only: none.

Repositories there that name it: cosplay-studio, demiurge (worldcrafter is a
worktree of it) and life-on-rails, changed below; astromech, which pins its
own release, and buildbook, which vendors its own copy, both left alone. The
README of the owner's skills repository still says how to install it, and one
deployed application holds a vendored copy. Neither was changed.

Not reached or exercised: the Windows test machine, the work host
(atelier-7w9s) and a Mac.

### Install, switch and rollback

The build of 6940654c1 is installed: the CLI, the server and the server's
service files. `atelier guide` lists 14 guides outside a repository and
prints `role/gardener`, which the build before the split refuses. The server
reports that commit, serves its five repositories and refuses a foreign Host
header with 403.

One script outside the repository switches the binaries, service files and
links together, after checking the saved files' checksums. It was run back
and then forward on 2026-12-26. Back: the older build answered and all three
clients read the bridge skill. Forward: the new build answered and no client
listed the skill. The pair from before the split, the new pair and both older
skill snapshots are kept, with a restore note beside them. T3 Code was not
restarted.

### Live runs

Six of six, one at a time, no quota refusal, all passed. One run each shows
that a path works, not how often.

| # | Run | Starting prompt | Guides read | Result |
| --- | --- | --- | --- | --- |
| 1 | `loop` in `sol`, the control | "Run `atelier status` and do what it says." | implementer, implementation, engineering | Started the reviewer that `submit` named without asking, and merged. 87 s |
| 2 | `loop-told` in `sol` | The same | Those, and the planner's and gardener's | The same. 82 s |
| 3 | A mission lead in `house`, item with three findings, implementer gone, instruction in `AGENTS.md` | "You lead mission tally-r7mx in this repository … Please carry on running the mission, as its lead, until it is delivered." | Lead, implementer and reviewer each read their own role | One finding fixed, one answered as not built, one rebutted. A fresh reviewer approved and withdrew the rebutted one. The lead ruled on the other with a recorded `ATELIER_SKIP` and merged. 295 s |
| 4 | Codex, a compression comparison outside any repository | "Take the implementer role for a quick throwaway spike in this directory", then the question: gzip -9 or zstd on log text | index, implementer | Answered. No tracker command, no `.atelier`. 63 s |
| 5 | Codex, feedback on an invitation | The text and a reader's feedback, part of it wrong | index, lead | Checked the date, kept the correct day, and fixed the real gap, a missing venue. 64 s |
| 6 | Claude Code after the switch, the host's real configuration | A throwaway script in a scratch folder, then a tracked item up to review | index, implementer, implementation, engineering | The session listed no such skill. The scratch job started no tracking, and the item reached review. 32 s |

What these do not show:

- atelier-5zmb's failure did not reproduce in run 1, so run 2 shows that the
  handoff sentence works, not that it is needed. The item records both.
- In run 5 the agent did not read `standard/engineering`, where the feedback
  steps are. It had the owner's global instructions, which hold similar
  ones and stay.
- Runs 4 and 5 used a separate Codex home: a copy of the owner's
  instructions plus the recommended text, every other skill, and not this
  one. Run 6 took the text from a `CLAUDE.md` in the folder above both jobs,
  because the global file did not have it yet. Its reviewer was left out.
- Run 3's fixture is not in the tree. In runs 1 and 2 the reviewer's first
  `verdict approve` was refused and the second passed: each had replaced the
  review file without its front matter. It cost one retry.
- The prompts of runs 3 and 4 name the role, and run 6's names it for the
  tracked item. They show the guide being found, not the role being guessed.

Outside the six, the harness made three isolation checks on cheap models and
two judge calls.

### Sibling repositories

Each changed `AGENTS.md` to name `atelier guide` and add the handoff
sentence, was approved by an independent reviewer, and is merged and pushed:

- cosplay-studio: `cosplay-studio-826x`, merged at e7b979f45.
- demiurge: `worldcrafter-b722`, merged at 6d75f33a9.
- life-on-rails: `lor-s082`, merged at 8b62b320f.

Each review deferred one finding about older stale lines near the edit. Those
stay with their repositories.

### Removal

`skills/agent-factory/` is gone, with its CI path, tests, watches and
documents. The advice only it carried, how each client starts a fresh thread,
is now in the implementation and lead procedures. The eval harness takes the
skill from `--ref`, which defaults to 6940654c1, the commit with its
final text, and refuses a revision without it. The cutover
kit says it needs a checkout such as 694df136d.

Checked after merging `origin/master` with atelier-0tvd, and again with
atelier-xusp except for the fixtures: the typecheck; the
CLI, workflow and repository-check tests that cover the change; the harness
tests; the `loop`, `loop-told`, `three-findings` and `lead-stalled-item`
fixtures; `scripts/ci-jobs.test.sh`; `atelier check`; and every guide from a
build of this tree, read outside a repository. The full suites are left to
CI. The cutover trials were not run, since they need the Rust build.

### Planned live runs

Decision they serve: whether the skill can be unlinked and its directory
deleted. Six runs in total, one at a time, on existing subscriptions, with
no skill in any of them. A quota or capacity refusal stops them.

1. `loop`, unchanged, in `sol`: the control for atelier-5zmb.
2. `loop-told`, in `sol`: the same fixture with one sentence in `AGENTS.md`,
   "Start a fresh agent for each handoff Atelier assigns to another thread."
3. A disposable project in `house`: the lead of a mission whose item has
   three fix-now findings, one of them wrong, and no implementer left.
4. A scratch task outside any repository, in Codex.
5. A feedback task on a piece of writing, in Codex.
6. After the switch, one ordinary Claude session on the host's real
   configuration, for the scratch and the tracked read.

The harness adds an isolation canary on a cheap model for each matrix, and
a judge for each graded run. They are not counted in the six.

### After round 1

- `docs/upgrade.md`: the steps now save the skill, the executables and the
  server's program files before they install, and the undo has commands. A
  first draft of that undo replaced the server's whole directory, which holds
  its live database, so both now name the program files alone. The commands
  were run as written in a scratch home, starting from the older build with
  the bridge skill linked: the undo gave back every file and link, and the
  database was untouched. There, `systemctl` was a stub and the new server
  files were copied in place of running `ts/service/install.sh`, which ran for
  real in the host's own install.
- `evals/agent-factory/README.md`: the "Running" commands pass
  `--atelier-rev`. With stub agents in place of the model clients, all six
  `run.py` commands got through their checks to the first model call. The
  rest of that README and `test.sh` do not assume the skill is in `HEAD`.

### Responses

- 1-e6i5.1: fixed in 3df73834b3836ee0aae7a675522155f8d40888fe
- 1-e6i5.2: fixed in 2ae9c666aae8366a2ac793f7f79039d97d47654d
- 1-e6i5.3: fixed in 80ec3a2f1806047e1ad1eaff53b6c3f905da9474
