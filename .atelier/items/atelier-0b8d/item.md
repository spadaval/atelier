---
schema: atelier.item
schema_version: 3
id: atelier-0b8d
title: Read headings in atelier open as CommonMark does, as atelier check now does
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T21:13:41.553Z
---

## Goal

`atelier open`, and `atelier docs --links` through it, find a heading with
`headingsOf` in `ts/packages/core/src/project-links.ts`, a hand-written
reader. A second reader of atelier-4xxn reproduced three headings it does
not find, on 31 December 2026:

- `# _Decisions_` and `# [Decisions](other.md)`, whose raw Markdown is
  slugged, while `# **Decisions**` is found;
- a real heading after a list item that opens a fenced block, since the
  indented closing fence is taken for an opener (`markdown.ts`);
- every heading of a document that starts with a `---` thematic break, taken
  for front matter that never closes.

It also refuses a link to a heading that appears twice, and `#a--b` for
`## A & B`, both of which a forge's page opens.

`atelier check` no longer has these faults: since atelier-4xxn it reads
headings from the CommonMark tree `readDocumentText` gives
(`ts/packages/core/src/document.ts`) and compares them loosely
(`ts/packages/delivery/src/documents.ts`). So today a link can pass the check
and be refused by `atelier open`, or be listed as leading nowhere by
`atelier docs --links`. Move `atelier open` onto the same reader and the same
comparison, so there is one.

`markdown.ts` also reads record bodies, the way the retired Rust reader did.
Decide from the code whether its fence rule can change without changing how
a record reads, and leave records alone if not.

## Ready for review

- [ ] The three headings above, a repeated heading and `#a--b` each have a test in which `atelier open` finds them, and each failed before.
- [ ] `atelier check` and `atelier open` agree on every case of the heading tests in `ts/packages/cli/test/documents.test.ts`, or the Report lists where they differ and why.
- [ ] No record reads differently: the record tests pass unchanged.

## Scope

In: `project-links.ts`, `atelier open`, `atelier docs --links`.

Out: how records are parsed; resolving a link from a forge.
