---
schema: atelier.item
schema_version: 3
id: atelier-xusp
title: Let a project replace one guide without losing other additions
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-cdgo
implementers:
- thread:delegated-task:command%3Amcp%3Abc92a832-32a1-4273-936a-52622111bf6d%3Adelegate-task%3Ab1ac422c-1563-4d65-9768-d8b1e7bcb0fb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:24:53.875Z
---

## Goal

Allow a project to replace one bundled document explicitly. A project that
already appends Markdown must see the same parts in the same order after
the upgrade. A standalone project document still works.

## Ready for review

The lead refines cases after atelier-cdgo. Show default, addition,
standalone and replacement with real base revisions on both workflows.
Check the catalog, document, origin and relevant command pointers, in
text and supported JSON. Exercise invalid targets, missing replacement
content, branch-only edits and an unchanged neighboring guide. A replaced
role cannot erase tracking rules or cause project code to run. Validate
against the configured catalog. Test an alternate workflow missing the
target and an unanchored base. In both cases skip the inapplicable
replacement and its body and report why in text and JSON. Keep guide and
status readable on valid unanchored projects.

## Scope

Markdown policy, composition, tests and a documented migration and undo
example. Keep the extension trust model and lifecycle unchanged.
