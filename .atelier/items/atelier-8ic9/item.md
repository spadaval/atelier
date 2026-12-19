---
schema: atelier.item
schema_version: 3
id: atelier-8ic9
title: Resolve one Markdown or mission link at an authorized Git revision
status: open
mission: atelier-wrx4
labels: []
priority: medium
blocked_by: []
implementers: []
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

- [ ] From a directory outside any Git checkout, a CLI example and automated end-to-end test resolve the two links in the mission trial and check the actual Markdown and mission body. Separately verify the relative control in its folder. New folders need no configuration. Neither tree nor the external source mapping changes on reads.
- [ ] Tests exercise a moved checkout, identical basenames, duplicate grants, a renamed path, missing and ambiguous headings, revoked access after success and a disconnected source. No denied output reveals private metadata, source text, paths or raw errors.
- [ ] Tests reject malformed and escaping addresses, symlinks, invalid or mismatched missions and inappropriate blobs. A mission found only on another local branch is missing, even when that branch is checked out. Neither working-tree edits nor executable project files influence committed reads. The mapping cannot come from the link.
- [ ] Document the supported grammar, how to configure and remove a source, how to repair links and what the result proves. Record the before and after trial, focused test commands and typecheck in the Report.

## Scope

Use the Bun CLI and a reusable resolver in `ts`, with tests, help and
documentation. No daemon, automatic discovery, new writer or change to
the existing meaning of an opted-in summary source.
