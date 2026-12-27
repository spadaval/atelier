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

The lead refined these cases after atelier-cdgo and atelier-9lf6. Each is
shown with the compiled CLI on real base revisions in disposable projects,
under both workflows, in text and in the supported JSON.

- [ ] Default, addition, standalone and replacement: a project with no guidance, one that appends to a bundled guide, one with a standalone document, and one that declares a replacement in the accepted policy. A test pins the output an appending project had before this change. The catalog, the document, its reported origin and the pointers of `status`, `start` and `review` agree in each.
- [ ] A replacement affects only its address. A neighbouring guide and other additions are unchanged. The source of the effective document is reported. Undo is removing the declaration, and the text when appropriate, shown end to end.
- [ ] Duplicate, unknown and dangling targets, and missing or empty replacement text, are refused against the configured workflow's catalog with a message that names the address. A malformed policy fails as before.
- [ ] A replacement declared or edited only on a branch has no effect until it is on the base, so a branch cannot change the review guidance applied to itself. A replaced role leaves the procedures and command output a tracked agent is pointed to. No guide read imports or runs project code or an extension. The documents say which addresses may be replaced, which may not, and why.
- [ ] With a `--workflow` selection that lacks a declared target, and with a valid but unanchored policy, `guide` and `status` exit 0, keep bundled text and ordinary additions, skip the inapplicable replacement and its body, and say in text and JSON what was ignored and why. The unanchored warning and the extension trust rules are unchanged.
- [ ] An old client refuses the new policy key visibly: the Report shows what the installed 0.13.0 prints. The documents give the minimum supporting version. Current projects need no configuration change.
- [ ] `docs/product.md`, `docs/design.md` and `ts/README.md` cover replacement, with a migration and undo example.

## Scope

Markdown policy, composition, tests and a documented migration and undo
example. Keep the extension trust model and lifecycle unchanged.
