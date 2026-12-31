---
schema: atelier.item
schema_version: 3
id: atelier-sabl
title: Move the guidance policy and the review, plan and validate handlers into atelier.ts
status: building
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-uckh
implementers:
- thread:delegated-task:command%3Amcp%3A9138079b-2207-4bfd-9393-3b567d7820a8%3Adelegate-task%3A590b93f7-1298-4ba0-bb4f-d6e6c98a65ed
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:53.742Z
---

## Goal

Which bundled guidance a repository uses, which bundled documents its own
replace, and its `review`, `plan` and `validate` handlers are fields of
`atelier.ts`. `.atelier/workflow.toml` and the one-module extension loader
go. The Markdown under `.atelier/guidance/` stays where it is: it is
content, not policy.

What this owes the Outcome: one loader and one trust decision for
everything a repository can make the tool run, and one fewer file. No
tracked repository on the first host has a `workflow.toml`, so nothing is
converted; the tests are what must carry over, the fail-closed ones first:
a validator that cannot run never passes.

## Ready for review

- [ ] `guide`, the review and plan briefs and `validate` take the policy from the base's `atelier.ts`, and the existing policy and engine tests pass against it, the refusals for an unanchored base, an untrusted clone and a broken handler included.
- [ ] A handler may import a file of the repository, which the one-module loader could not; a test shows it.
- [ ] `atelier eval` takes a repository's record kinds from the same default export, and the example projects under `ts/examples/` are rewritten to that shape and still pass `bun examples/run.ts`. `atelier-server`'s `programs.ts` still reads committed records without running anything.
- [ ] No source file reads `.atelier/workflow.toml`, and `engine.ts` no longer writes a module to a temporary directory of its own.
- [ ] `docs/product.md` and `ts/README.md` say where the policy lives.

## Scope

In: `ts/packages/workflow/src/policy.ts` and `engine.ts`, their callers and
tests, where `eval` finds the kinds, the examples' entry files, the two
documents.

Out: the text of any bundled role, procedure or standard.
