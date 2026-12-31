---
schema: atelier.item
schema_version: 3
id: atelier-2vny
title: "Spike: program records and delivery through one set of ordinary commands"
status: open
mission: null
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:47:02.725Z
---

## Goal

Find out, with something to look at, what "one workflow model" should mean,
before any of it is planned. Sumeet's direction of 30 December 2026 asks
for delivery (mission, item, review, merge) and the record kinds added in
December (program, question, experiment, decision) "expressed in the same
workflow model and operated through normal `atelier` CLI commands instead
of `atelier eval`". Two readings fit those words, and they cost very
different amounts:

1. **One surface.** `status`, `list`, `show`, `new`, `set`, `log` and one
   verb that moves a record between states work on every kind a repository
   declares. Each record is one Markdown file with front matter. Delivery
   keeps its own commands and its rules stay in code; `atelier eval` goes.
2. **One engine.** The item and mission lifecycle is also declared as
   states, transitions and predicates, and the commands read it from there.

The design record lists "a configurable workflow file" and "transition
actions with side effects" under Tried and removed, so the second reading
needs evidence the first does not.

Build it rough on `spike/one-model`, which never merges, cutting every
corner that does not change what the owner sees:

- A scratch repository with stand-ins for a notes vault's program records,
  where `atelier status` lists programs and what each waits on, `show`
  prints one, and one command records a decision and one concludes an
  experiment, with no TypeScript typed at a prompt.
- The same records as single Markdown files with front matter, beside the
  `item.yaml` and `body.md` pair they are today.
- The item lifecycle written as a declaration, printed, and compared with
  what `ts/packages/core/src/transitions.ts` answers for every item in this
  repository's history. The count of disagreements is the finding.

Three programs read the December record form today, and a plan made from
this must move each in the same pass: `atelier-server`'s `programs.ts`, the
viewer of the owner's notes vault, and that vault's own instructions.
`atelier-n248`, `atelier-5l1y` and `atelier-xgqg` were written for the
same question before the web app was removed; the mission planned from
this spike absorbs or drops them.

## Ready for review

- [ ] `spike/one-model` is pushed, and the Report says in one paragraph each what `status` prints in a notes vault and in a code repository, what a record file looks like before and after, and what `atelier.ts` holds for the kinds.
- [ ] The Report gives the parity count for the declared item lifecycle against this repository's history, and names each rule of delivery the declaration could not say.
- [ ] The Report recommends one of the two readings, says what the other would cost, and lists the questions put to the owner with what he was shown.
- [ ] Nothing from the spike branch is merged.

## Scope

In: a throwaway branch and this item's Report.

Out: any change to `master`, to a real repository's records, or to
`atelier eval` as shipped. Planning the mission is the planner's next step,
with the owner.
