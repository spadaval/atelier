---
schema: atelier.item
schema_version: 3
id: atelier-21lk
title: Give this repository's components and one application repository's their design and threat-model contracts
status: approved
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-4xxn
- atelier-ekqo
implementers:
- thread:delegated-task:command%3Amcp%3A2937d292-5107-4b5b-b20b-02d919dbc48a%3Adelegate-task%3Acfe2adab-c8b5-45f2-81a8-0150216c9656
- thread:delegated-task:command%3Amcp%3A31c15160-da8d-46c5-8267-18cd9629d516%3Adelegate-task%3Ab916969c-194b-4ef9-97cc-f4ccf2f3e866
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:47:01.212Z
---

## Goal

Two real repositories use what the mission built, which is what shows it
is useful inside a repository and not only to a reader outside it.

This repository declares its components with a design document each, and a
threat model for `atelier-server`, which has a real boundary: a loopback
listener, a bearer token and a tunnel. One application repository does the
same for its parts, with `DESIGN.md` and `THREAT_MODEL.md`. The planner's
choice is the private repository that serves the owner's notes vault: it
already has a threat model its reviewers used, it has a user-facing part,
and it has no Atelier records, so it also shows that the checks need none
(`decisions.md`, 9). Its lead adopts it under that
repository's own rules.

What this owes the Outcome: the **adopted** criterion, and an honest
account of what the contracts cost to write.

## Ready for review

- [x] `atelier check` passes on this repository's base with every component's documents declared, and `atelier docs` shows no declared document behind its component at the commit this lands.
- [x] Each document here was written or corrected from the code, and the Report says how long the contracts took and which required heading, if any, had nothing true to say.
- [x] The review brief of a change to `atelier-server` in this repository names its threat model, and the Report quotes the line.
- [x] The application repository's lead reports the commit at which its `atelier.ts` declares its components and `atelier check` passes there. That repository has no items, so `atelier` shows its threat model to no reviewer; its own review instructions point at the file, as they do today.
- [x] The review brief names each document a component declares in `docs`, with its kind, and tests show it; a document in `docs` and `review.docs` is named once.

## Scope

In: this repository's `atelier.ts` and documents; the review brief naming a component's kinded documents; the report from the second repository.

Out: writing the second repository's documents from here.

## Report

A reviewer of a change to `atelier-server` is now shown its threat model, and
one of a change to the command is not. The review brief used to print
`review.docs` alone, so a `threatModel(...)` declared in `docs` was checked
and reported on and shown to no reviewer. It now names every document a
component declares, once, with the kind `docs` gives it, and `atelier.ts`
declares the threat model only in `docs`. The `atelier` installed on this host
is older and shows no document declared only in `docs` until a newer build is
installed.

The brief's line on edits to the review policy follows the same list, so it now
also names an edited document that only `docs` declares, a design included.

The server is a third component, `atelier-server`, inside `atelier-ts`. It
declares `docs/architecture/server.md` as its design and the new
`docs/architecture/server-threat-model.md`. `atelier-ts` declares
`docs/design.md`, and `agent-factory-evals` declares its README with headings
of its own. Nothing is marked `userFacing`.

### The brief of a server change

From `brief` in a scratch repository with this `atelier.ts`, for a change to
`ts/packages/server/src/server.ts` (the commit is the scratch base's):

```text
- atelier-server, in ts/packages/server/: production.
  Guidance: It runs as the owner with no sign-in, so read the threat model first. A hole in a defence it states is a finding, and so is a new route or command it does not cover. Hardening what it lists under Not defended is not, unless the reason given there is wrong.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    design: git show 26c965516ff4:docs/architecture/server.md
    threat model: git show 26c965516ff4:docs/architecture/server-threat-model.md
```

`dogfood.test.ts` holds this for this repository. In `components.test.ts`,
three new tests hold it for any: a document only in `docs` is named with its
kind, from the base or, for a component the branch adds, from the branch; one
in both lists is named once; and one the base lacks is said to be missing. All
three, and the two in `dogfood.test.ts` that read the brief's documents, failed
on the old brief.

### The checks, at 04bed51db on the branch

The build in this tree:

```text
Every record reads.
The atelier.ts of the checkout is valid (3 components).
The 6 documents it declares hold: headings and links.
```

The installed 0.13.0, `atelier check --at atelier-21lk`. It is older than the
document checks, so it says nothing about the documents:

```text
Every record reads.
The atelier.ts of 04bed51dbfa2bb36a9fd945d39dd2c709fac997e is valid (3 components).
```

Neither was run on the base, which has none of this until the merge. The check
refused one thing, rightly: `server.md` had no `Decisions` heading.

### What the contracts cost

An agent wrote them, by the clock:

- **Threat model:** about 2 minutes 20 seconds from first reading the server's
  code to a draft, and 26 seconds of correction. Some of that time also went
  to reading the design documents, so it is an upper bound.
- **Declarations:** seconds to type. Deciding them happened during the reading
  above and was not timed apart from it.
- **Correcting the documents they name:** 1 minute 16 seconds, and 34 seconds
  for the tests. Small rewording followed.

No required heading of the threat model lacked something true to say. For the
design kind, `Decisions` fitted two documents of three. `server.md` had none;
its new section is true, but partly repeats rows of `docs/design.md`. The evals
README keeps no list of decisions, and one would have been written for the
check, so it is declared with `Arms` and `Grading`, where its choices already
stand with their reasons.

### What `atelier docs` said

First, with the declarations as they then were, the threat model in both lists,
and before any document was corrected:

```text
6 documents are declared in this checkout's atelier.ts. First come those whose component has changed most since the document did.
A count says what to read first, and a missing path may be named on purpose: neither says that a document is wrong.

docs/product/agent-factory.md
  Declared by agent-factory-evals (review.docs).
  Last changed 2026-12-27, in bfa7ec098.
  3 changes to evals/agent-factory/ since:
    2026-12-31 203c079f7 Merge atelier-mob2: Move every tracked repository on the first host to atelier.ts in one pass, and delete the TOML files
    2026-12-31 dc469d7c6 Merge atelier-sff0: Declare components in atelier.ts, and delete the descriptor files and their scan
    2026-12-31 f3867e828 Merge atelier-uckh: Read slug, base, forge and root merge checks from atelier.ts at the base's tip, in every command
  10 more changes touched only paths agent-factory-evals watches.

evals/agent-factory/README.md
  Declared by agent-factory-evals (design, review.docs).
  Last changed 2026-12-31, in dc469d7c6.
  1 change to evals/agent-factory/ since:
    2026-12-31 203c079f7 Merge atelier-mob2: Move every tracked repository on the first host to atelier.ts in one pass, and delete the TOML files
  6 more changes touched only paths agent-factory-evals watches.
  Names 4 paths that are not in the repository:
    lines 395, 406: crates/ (deleted 2026-12-12, in 4c777431c)
    line 414: .atelier/workflow.yaml (deleted 2026-11-11, in 7f499285e)
    line 415: .atelier-state/ (deleted 2026-06-11, in dbdf7d87a)
    line 515: skills/agent-factory (deleted 2026-12-27, in bfa7ec098)

docs/architecture/server-threat-model.md
  Declared by atelier-server (threatModel, review.docs).
  No commit here has it yet, so there is nothing to count from.

docs/architecture/server.md
  Declared by atelier-server (design).
  Last changed 2026-12-31, in 5824b43c6.
  Nothing in ts/packages/server/ has changed since.

docs/design.md
  Declared by atelier-ts (design).
  Last changed 2026-12-31, in 9560385db.
  Nothing in ts/ has changed since.
  Names 12 paths that are not in the repository:
    lines 102, 122, 125: crates/ (deleted 2026-12-12, in 4c777431c)
    lines 120, 124, 2092: next/ (deleted 2026-11-11, in b54e6f1e1)
    lines 468, 2383: .atelier/config.toml (deleted 2026-12-31, in 203c079f7)
    line 1617: crates/atelier-core/src/log.rs (deleted 2026-12-12, in 4c777431c)
    line 1618: crates/atelier-cli/src/history.rs (deleted 2026-12-12, in 4c777431c)
    line 1641: crates/atelier-core/src/summary.rs (deleted 2026-12-12, in 4c777431c)
    line 2146: crates/atelier-cli/tests/rounds.rs (deleted 2026-12-12, in 4c777431c)
    line 2152: crates/atelier-cli/tests/disputes.rs (deleted 2026-12-12, in 4c777431c)
    line 2159: crates/atelier-cli/tests/cleanup.rs (deleted 2026-12-12, in 4c777431c)
    line 2170: crates/atelier-cli/tests/log.rs (deleted 2026-12-12, in 4c777431c)
    lines 2329, 2394: desk/ (deleted 2026-12-31, in 519995437)
    line 2374: t3-extension/ (deleted 2026-12-17, in c06d9e2d0)

ts/README.md
  Declared by atelier-ts (review.docs).
  Last changed 2026-12-31, in 9560385db.
  Nothing in ts/ has changed since.
```

At 04bed51db no declared document is behind. All six read "Nothing in ... has
changed since", and the missing paths are the same. Every one of the six was
changed for something it had wrong or lacked, or is new. No `verified_at` was
written. The zero means only that: it does not say each document was verified
whole.

### What was read against the code

- **`server-threat-model.md`:** written from `ts/packages/server/src`,
  `ts/service` and core's trust and base code. Of `read.ts` only one function
  and its Git calls were read, and the `api/` types were not.
- **`server.md`:** read whole. What it says of the card flags was compared only
  in part.
- **`docs/design.md`:** compared for Components, `atelier.ts`, Site, the
  server's rows and who runs which build. The record formats, Status, Threads
  and roles, Merge, Hooks and The forge were not read. Much of it still
  describes Rust 0.10.0, as its introduction says.
- **`ts/README.md`:** the introduction, Layout, Build, Component checks and The
  server were read; Setting up and `eval` in part; the rest was not.
- **`agent-factory.md`:** read whole; compared for the guidance tree, the seats
  and the role lengths.
- **The evals README:** read whole; compared for scenarios, setups, arms, job
  defaults and CI's parts. Its recorded results were not checked again.

### The application repository

As its lead reported it, and not checked here: the owner's notes server adopted
`atelier.ts` for three components and two documents in its own pull request,
reviewed once there, not yet merged. `atelier check` passes there at commit
`5cc4643` of that pull request, with no Atelier records, hooks or tracker. It
cost under two minutes. The hard part was design headings for a document
that serves more than one component, for which it used a declaration's own
`headings`. Its
first `atelier docs` report said nothing useful about the document its own
adopting edit had just touched.

### After the approval

Review 1-br3p approved the item and deferred one finding, and a second,
advisory reader checked the threat model against the code and the diff for
anything private. The lead made these changes on the branch, without taking
the item over, since each is a sentence or a list entry the readers' evidence
decides:

- **Three sentences of the threat model said more than the code does.** It
  said the server fetches only on a timer: in a partial clone Git may fetch a
  missing object for a read, and the timer runs only where `fetch_seconds` is
  not zero. It said T3 Code's token is revoked at a stop: the stop tries and
  does not check. It said every file in the data directory is `0600` again at
  each start: only the database's files and finished backups are. Each now
  says what the code does.
- **The server now watches `trust.ts`, `base.ts` and `ts/scripts/build.ts`**
  (finding 1-br3p.1), so a change to who trusts a clone, which commit is the
  base, or the build's flags names the threat model to its reviewer. The
  design record's row says so.
- **One sentence above on the application repository was made less
  particular.** The second reader held that its review state, the commit and
  what the contract cost there are private. The lead kept them: the mission's
  criterion asks for the commit, and the rest is evidence about this tool.

Checked after them: `dogfood.test.ts`, `components.test.ts` and
`public-files.test.ts` pass, and `atelier check` from this tree and from the
installed build both accept the branch's `atelier.ts`.

### Not tested

`components.test.ts`, `docs.test.ts`, `dogfood.test.ts`, `public-files.test.ts`
and the typecheck pass. The server's
tests, `guide.test.ts`, the full suite, a build and a running server were not
run. No claim in the threat model was tried as an attack.

### Left for other items

- `docs/design.md` needs its rewrite for the Bun build.
- `ts/README.md` and a comment in `setup.ts` still speak of a time before the
  first host's cutover.
