---
schema: atelier.item
schema_version: 3
id: atelier-sff0
title: Declare components in atelier.ts, and delete the descriptor files and their scan
status: building
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-uckh
implementers:
- thread:delegated-task:command%3Amcp%3Ad3fc0225-a998-43e0-b099-19ef6c3479da%3Adelegate-task%3A196a7ce2-2a47-4b07-8fac-2f2877a7f161
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:52.234Z
---

## Goal

Components are values in `atelier.ts`, written there or imported from a file
beside their code, and the tool stops scanning the tree for
`atelier-component.toml`. A component keeps everything a descriptor holds
today and gains two fields that later items read: `userFacing`, and its
documents named by kind. Declaring one component turns components on, so the
`components = true` key goes and `atelier-oz72` is dropped with it.

What this owes the Outcome: the rules of `docs/product.md`, "Which checks a
merge runs" and "What a reviewer is told", hold exactly as written, with
"the base's descriptor" now meaning the component of that name in the
base's `atelier.ts`. This is a move, not a redesign.

## Ready for review

- [ ] `affected`, `status`' forecast, `merge`'s selection, the review brief's Component standards and `patterns` read components from `atelier.ts`, and the cases of the existing component tests pass against it. The Report lists any case dropped, with the reason.
- [ ] A branch that edits a kept component's checks, in `atelier.ts` or in a file it imports, still runs the base's, and runs every check, as an edit to `config.toml` does today. One that moves a component keeps its name's review guidance from the base, runs its checks from the new directory and prints no "not run" line; one that renames or deletes it behaves as the product specification says. Tests show each, with fixtures that have checks, since this repository's two components have none.
- [ ] A branch whose `atelier.ts` and imported files are the base's byte for byte is never run: a test shows `status`, `affected`, `review` and the hook on such a branch load only the base's module. A branch that changes one has it evaluated in a child process with a time limit, its data taken and no function of it called; one that throws or outlives the limit gives a refusal naming the branch. `docs/product.md` says that trusting a clone trusts its branches' policy files, and nothing claims they are confined.
- [ ] The fixtures of `evals/agent-factory/scenarios/component-standards/` declare their component in `atelier.ts`.
- [ ] `atelier.ts` and every file it imports count as code wherever they sit, so a backlog branch cannot change one. A test shows it.
- [ ] `ts/packages/core/src/patterns.ts` reads components from the same function as everything else.
- [ ] `userFacing` and typed documents are accepted and validated as far as descriptors' `review.docs` are today: each named file exists inside the repository. Nothing else reads them yet.
- [ ] This repository's two components are declared in its `atelier.ts`, and the test that compares them with the descriptor files names itself as one the cutover deletes.
- [ ] No source file under `ts/packages/*/src` reads `atelier-component.toml` or the `components` key, and the descriptor cache is gone or keyed to what the project was built from.
- [ ] `docs/product.md`, "Components", and `docs/design.md`, "Components", describe what exists, the second without the Rust names it still carries.

## Scope

In: `ts/packages/delivery/src/components.ts` and its callers, the two
documents' Components sections, this repository's `atelier.ts`.

Out: reading documents' contents (atelier-lskr, atelier-4xxn), the
`userFacing` line (atelier-ekqo), deleting the descriptor files from this
repository's tree (atelier-mob2), and `scripts/ci-jobs.sh` (`atelier-qnjx`).
