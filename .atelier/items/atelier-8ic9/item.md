---
schema: atelier.item
schema_version: 3
id: atelier-8ic9
title: Resolve one Markdown or mission link at an authorized Git revision
status: building
mission: atelier-wrx4
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3Ab1b462dc-1fcf-4d71-b041-faddaba514e0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-19T17:24:47.408Z
---

## Goal

Open a portable project link from outside a checkout. Give the reader
the source text, project, exact commit and location needed to verify a
decision or mission without knowing the machine's layout.

## Ready for review

- [ ] From outside any Git checkout, a CLI example and an automated test open the document with and without its heading, the mission body and a file in a new folder. Compare the returned commit and content with Git. Check the same-folder control separately. Neither Git tree nor the mapping changes on read.
- [ ] Return the whole Markdown file and the unique heading line when requested. Test missing and ambiguous headings, front matter and code fences. Refuse mission fragments, invalid or mismatched mission records and a mission found only on another branch, even if checked out.
- [ ] Exercise a moved checkout, identical basenames, duplicate bindings for one key, a renamed document and a disconnected source. Verify the checkout root. A missing nested checkout cannot resolve through a parent. A duplicate blocks its key without affecting unrelated keys.
- [ ] After success, withdraw the grant. An origin, execution trust or an opted-in Desk summary must still give the same denial as an unknown key. Withhold target metadata, content, paths and raw errors. The link never supplies the mapping.
- [ ] Reject malformed or escaping addresses, symlinks, invalid UTF-8, binary content and blobs over 1 MiB. Check size before reading a blob. Working-tree edits and executable project files have no effect.
- [ ] Document grammar, local binding, revocation, trust limits and the number of source edits to repair a rename. Report the before and after trial, repair count, focused tests and typecheck.

## Scope

Use the Bun CLI and a reusable resolver in `ts`, with tests, help and
documentation. No daemon, automatic discovery, new writer or change to
the existing meaning of an opted-in summary source.
