---
schema: atelier.item
schema_version: 3
id: atelier-8ich
title: Let agents plan, claim, submit and independently review work through the new CLI
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-9i5w
implementers:
- thread:delegated-task:command%3Amcp%3A92b205c9-eceb-4fcb-a632-12735304ff40%3Adelegate-task%3Aee88d630-1556-4982-8318-37c38726e045
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:37.860326432Z
---

## Goal

Make mission planning, assignment, review and completion real operations on durable shared records.

## Done when

- [x] Exercise new and existing projects through an actual mission and a standalone item, including distinct plan authorization, lead, implementation and review responsibilities. Preserve intent, design, evidence, omissions and recoverable handoffs.
- [x] Persist independent review writeups and answers. Test changes, resubmission, prior findings, conditional approval, competing claims, wrong actors, stale submissions and unfinished outcomes. Show the next useful action to each agent.
- [x] Test historical decisions, malformed inputs and deliberate negative controls. Supply the commands and typed operations needed by the delivery and workflow items.
- [x] Exercise allocation on unmerged branches (atelier-jk0s), agent session hooks, Pi and the existing handoff-guard interface.

## Scope

Use existing Git-backed data where possible. Coordinate command registration and integration tests with the lead.

## Report

Agents can now run a whole mission and a standalone item through `atelier-next`
alone, from `plan` to `close`, with each write committed to the right branch
by compare-and-swap and read back by the strict reader. Nothing is pushed or
merged: `mergeGate` and `authorizePlan` are the typed entry points for
atelier-2463, and `Done.task` and the `status` role lines are what atelier-svrd
words around. `ts/README.md` lists the commands, the rules each operation
checks, and the go-ahead record.

### What landed

- `ts/packages/core/src/lifecycle.ts`: `plan`, `file`, `recordGoAhead`,
  `authorizePlan`, `lead`, `claim`, `claimNew`, `submit`, `openReview`,
  `verdict` (with `judgeVerdict`), `respond`, `close` and `mergeGate`. Each
  returns a `Done` or fails with `Refused` (conditions, each naming its
  resolver) or `WriteRefused` (moved, exists, dirty, invalid).
- `commit.ts` (plumbing commit, `update-ref` from the tip read, worktree
  sync that never overwrites another thread's uncommitted file), `edit.ts`
  (front matter edited through a YAML document, so unknown fields survive),
  `ids.ts` (allocation).
- `actions.ts`: the Rust verdict rule as `verdictConditions`, the approved
  requirements and the conditional-fix order as head conditions, `refused`
  conditions with a typed reason. Orientation version 2.
- `atelier-next` commands for every operation, exit 0/1/2, `--json`.
- `scripts/replay.ts` and `scripts/mirror.ts`.
- `pi-extension/lib.ts`: its checklist reader read only `## Done when`, so it
  said "nothing written" for every item using `## Ready for review`. It now
  reads either.

### Evidence

Run in `ts/`: `bun run typecheck` passes; `bun test` gives 64 pass, 0 fail,
with `ATELIER_BASELINE` set to a Rust 0.11.0 build so the Rust reader checks
every branch the tests write.

1. Missions and standalone items. `lifecycle.test.ts` "a mission from plan to
   close" runs a new repository through plan, filing, two blind plan reviews,
   the human's go-ahead, merge, `lead`, claim, submit, review, changes,
   respond, resubmit, approve and close, with planner, lead, implementer and
   reviewer as distinct threads, and ends with `atelier check` (Rust) reading
   every branch. "a standalone item" covers an item with no mission. An
   existing project: `atelier-next status`, `check`, `authorize atelier-lbf7`
   ("merged under the earlier rule") and `gate atelier-8ich` on this
   repository, and the replay below on five others. Handoffs: an interrupted
   review is taken over by `review`, an item by `start`, and the old holder is
   then refused. Intent, design and omissions live in the records' Goal,
   Scope and Report, which every write preserves byte for byte outside the
   fields it sets.
2. Reviews. Writeups and answers are committed records (`reviews/<round>-*.md`,
   `### Responses`). Tested: changes, respond, resubmit, round 2 carrying the
   open finding, conditional approval with an unfixed condition, a fix dated
   before the verdict, requirements edited after approval (`next` goes back to
   submit), a claim race lost with `write:exists`, wrong actors (not holder,
   self review, planner reviewing, reviewer taking over the item, reviewer
   merging), a stale review after the code moved, recovered by `review` moving it to the new code, a submit with unticked or no
   checklist lines, and closes refused while an item is open or a Result is
   missing. After each step the test reads `next` for each thread, and a fresh
   read shows a plan's reviewer its file and verdict command, and its planner
   what the plan waits on. The round 1 review's regressions ("round 1 review
   of atelier-8ich") cover a staged change in the way of a write, a submit
   draft that rewrites `implementers`, and a close on a branch that also
   files an open item in the mission. Round 2's ("round 2 review of
   atelier-8ich") cover a replacement reviewer in a checkout made after the
   first review opened, reaching a verdict by editing only the body, and a
   close refused when another branch's finished copy of an item would hide
   the open copy the closing branch lands. Round 3's ("round 3 review of
   atelier-8ich") cover a closing branch that edits only an item's Goal,
   which neither undoes the base's newer assignment of the item to the
   mission nor its newer completion. Round 4's adds the same close after the
   item went through claim, submit, an approval and a Git merge, which leaves
   `status: approved` on the base and reads as done.
3. History and controls. `bun scripts/replay.ts` on read-only temporary
   mirrors replayed 819 recorded item verdicts (atelier 254, life-on-rails
   122, astromech 125, buildbook 223, demiurge 95, cosplay-studio 0): every
   one accepted, and 4,095 negative controls (self review, wrong holder,
   opposite verdict, changes with nothing open, code changed, re-pointed
   review) every one refused for its intended reason. Malformed inputs:
   hand-broken review files, a bad finding name, a blank answer, unknown IDs,
   filing on the base, a bad branch name and a multi-line direction are each
   refused with a reason before anything is written ("malformed inputs"), and
   a record the reader would refuse is never committed ("writes"). The commands
   and operations for 2463 and svrd are listed in `ts/README.md`.
4. Allocation and clients. The "allocation" test allocates past IDs on local
   and fetched unmerged branches, branch names and unreadable record
   directories (atelier-jk0s). `integration.test.ts` runs the commands
   as separate processes, as the session hooks do (status from a subdirectory, `check` exit
   codes, a one-line error outside Atelier), feeds `status` to Pi's own
   parsers in `pi-extension/lib.ts`, and passes the reviewer task through
   `handoff-guard` as a Codex `PreToolUse` event (allowed) with a fused-words
   control (denied). `node --test` in `pi-extension`: 13 pass.

### Authorization (the lead's ruling)

`authorizePlan` keeps review and the human's go-ahead as separate
conditions: two independent round-1 verdicts and each fix-now finding
answered, resolved by planners and reviewers; and a go-ahead, marked a
decision owed by the human. The go-ahead is one line under
`## Authorization` in `mission.md` on the mission's branch:

```
- Go-ahead from <whom> for the plan at <commit>, relayed by <thread>, <time>: <their words>
```

It covers the plan while Why, Outcome, Success criteria, Scope and Authority
read as at `<commit>`. `atelier-next authorize <M> --from WHOM --direction
"..."` records it; a thread cannot name itself, and a plan reviewer cannot
record one. Rust 0.11.0 reads the section. Tested: two approvals and no
go-ahead do not authorize, nor does a go-ahead with a missing or
self-reviewed verdict, nor a go-ahead from before an Outcome edit.

### Proposed architecture.md text

> **Lifecycle operations.** `@atelier/core` owns every record write. An
> operation takes a session (repository, view, caller, checkout) and returns a
> `Done` or fails with `Refused`, whose conditions name who resolves each, or
> `WriteRefused`. It builds one commit in a private index from the branch tip
> it read and moves the branch with `git update-ref <new> <old>`, so
> concurrent writers cannot both win; a checkout with the branch out gets the
> changed files unless they hold someone's uncommitted edit. Every record is
> read back by the strict reader before the commit. Operations commit and
> never push; delivery (atelier-2463) pushes `Done.written.commit` and merges
> after `mergeGate`. The CLI and every other client are thin callers.
>
> **Plan authorization.** A plan is authorized when two independent round-1
> verdicts exist, each fix-now finding is answered, and the human's go-ahead
> covers the plan as it stands. The go-ahead is a line under
> `## Authorization` in `mission.md` naming who gave it, the plan commit, the
> relaying thread if any, and the time; an edit to Why, Outcome, Success
> criteria, Scope or Authority after that commit needs a new one. A mission
> merged before this rule reads as authorized under the earlier rule.

### Limitations and departures

- Plan verdicts are not replayed: Rust's plan history has no checkable
  pre-verdict state to compare against.
- Not ported: drops, `set`, amendments to an agreed plan, `respond` on an
  agreed mission, deferred-finding settlement, `ATELIER_SKIP`, the round cap,
  and the brief's components section.
- A plan's round-1 reviewers each get a brief with `git show`, not a blind
  checkout; both template files sit on the mission branch, so a reviewer who
  looks can see the other's file after it is committed.
- `next` prints `atelier merge` (the installed Rust command) until 2463.
- CI has no job for `pi-extension` tests, and `ts/` has no component
  descriptor; both predate this item. The TS integration test does load Pi's
  parsers, so CI's ts job covers the change to `lib.ts`.
- The installed tracker 0.10.0 rejects the `## Ready for review` heading these
  records already use; 0.11.0 and CI's 0.12.0 read them.
- Missions merged without a go-ahead read as "merged under the earlier rule".

### Questions

- Should the go-ahead also be required before `lead`, or only reported by
  `authorize`? `lead` currently checks only that the mission is agreed, which
  is what merging the plan sets.

### Responses

- 1-t5fn.1: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
- 1-t5fn.2: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
- 1-t5fn.3: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
- 1-t5fn.4: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
- 1-t5fn.5: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
- 2-fo5j.2: fixed in 2fdd55aa14ecde349bddbbe90050c95e3ac90f7f
- 2-fo5j.4: fixed in 2fdd55aa14ecde349bddbbe90050c95e3ac90f7f
- 3-tr0u.3: fixed in d83c0da3909668733c078dc3502e4f00825c7f62
- 4-68o4.1: fixed in c3b5983e6421f62b1711b84e6adbd6083dfbcdf6
