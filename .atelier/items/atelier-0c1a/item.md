---
schema: atelier.item
schema_version: 3
id: atelier-0c1a
title: Start a plain decision note and check its citations without registering a folder
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3A88b047c2-1bfa-49ed-90c3-2c73ba37987d
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-19T21:16:35.999Z
---

## Goal

Someone returning to a decision needs its evidence and the next useful
action. Today Library can follow a link but a writer starting in a new
folder has no small example or check for leaving those clues. Give a
project a plain Markdown starting point that works in an existing layout
and stays optional.

## Ready for review

- [x] Show the suggested layout and provide copyable starter text for a
      project overview and one decision. Include the decision, evidence,
      rejected option and reason, and next check. Offer a command to
      print the starter without writing to the project. Show safe use
      in a new folder and a project-specific template or heading override.
- [x] Offer a separate, opt-in check for a chosen decision file. Flag
      missing evidence, an empty next check and malformed Atelier
      addresses with useful locations. Count real Markdown citations
      including references. Exclude examples in code and front matter.
      Reuse the Library parser. Never read through a link, infer a grant
      or treat a note as a typed work record.
- [x] Exercise a fictional return. Start in a new folder, cite a relative
      file and a project, find and fix a bad citation, and repeat with a
      project override. Show that unrelated files, the index and branch
      stay intact. Show both the passing and failing commands. Run tests,
      typecheck and repository checks.

## Scope

Keep this a small runnable example in the TypeScript component with
discoverable instructions. No new installed commands, required folders,
registry, automatic hooks, network calls, reader gates or record changes.
Existing projects may ignore the example completely.

## Report

Added the optional [decision-note example](../../../ts/examples/decision-notes/README.md),
linked from `ts/README.md`. It prints an overview or decision to stdout, or a
caller-selected local template literally. A separate check reads one chosen
note, requires an evidence citation and next action, and reports malformed
Atelier citations at their use lines. Existing layouts can override the two
heading names. The example adds no installed command, registry, hook or
required check. All code and fixture inputs stay in the TypeScript component.

Library's `markdownCitations` and `parseProjectAddress` supply the citation
and address rules. CommonMark supplies section boundaries and prose detection;
the TypeScript development dependencies now name its already-locked parser
version directly so the example resolves it with Bun's isolated installs.
No Library implementation or component descriptor changed.

Validation passed locally on Bun 1.5.0:

- `bun install --frozen-lockfile` and `bun run typecheck` from `ts/`.
- `bun test examples/decision-notes/notes.test.ts`: 11 tests passed, including
  reference forms, code/front-matter exclusion, original diagnostic locations,
  section boundaries, CLI refusals and the fictional return.
- `bun test packages/core/test/library.test.ts packages/core/test/project-links.test.ts`:
  30 existing tests passed alongside all 11 example tests.
- `bun examples/decision-notes/run.ts`, `atelier check` and `git diff --check`.

The fictional return creates a disposable Git project and a new notes folder,
cites a relative observation and a fictional project, detects an uppercase key
in a reference citation at line 12, repairs it, then repeats with a local
template and `Sources`/`Revisit` headings. It displays both exit 0 and exit 1.
Every command preserves unrelated file bytes, the staged index despite
additional unstaged edits, HEAD, refs and branch. Checking also preserves the
note bytes; no `.atelier/` directory appears. Only the exercise writes files,
inside its disposable fixture, and removes that fixture at the end.

Limits: this is a syntax/content reminder, not an evidence-quality judgment.
It does not open citations, validate target existence or headings, read grants,
execute project code, or interpret notes as work records. Human recall and
remote readers are untested. Local validation used the host's Bun 1.5.0;
CI runs the full suites and release builds.

The independent review found two errors that reproduced locally. A custom
evidence heading named "Next check" changed a second time when the next
heading was also customized. The starter now substitutes both original
headings in one pass. A citation containing only spaces no longer counts.
An Atelier address with leading spaces now fails the same parser as an
ordinary address. Both new tests failed before the fixes. All 41 focused
tests, the fictional return, typecheck and repository checks passed after.
