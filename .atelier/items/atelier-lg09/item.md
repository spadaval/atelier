---
schema: atelier.item
schema_version: 3
id: atelier-lg09
title: Resolve the base once in the shared model so a branch cannot choose the policy that judges it
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Add30f13f-a8af-4a7f-b464-e4deb81d1afc%3Adelegate-task%3Af914e4f4-fa67-49eb-b336-66828e45ee93
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T06:15:05.626305720Z
---

## Goal

Every reader of a repository agrees on which commit is the base and which configuration is trusted, so a branch cannot choose the policy, slug or guidance that judges it.

## Done when

- [ ] `@atelier/core` has one base resolution that `openRepository` and `openSession` build on and that other packages call. It reads the base's name and the repository's slug from the base tip's own configuration, never from the branch being read, and reads each ref directly, including a tracking ref that has no saved remote.
- [ ] A missing ref and an unreadable one are told apart. An unreadable base tip or configuration fails closed with a `Problem` that names it; no caller falls back to the checkout's copy.
- [ ] Tests in disposable repositories show a branch that edits the base name, the slug or the configuration does not change what the session selects, a fetched tip ahead of the local base is the one used, and an unreadable tip refuses. Each guard has a control that fails when it is removed.
- [ ] The comparison with the Rust tool on real histories still shows no differences, or the Report lists each one as intended.

## Scope

`ts/packages/core` and its callers' signatures. An enabler split out of atelier-svrd after three review rounds found the same cause: the session and the workflow package each decided the base. atelier-svrd then deletes its own `effectiveBase` and `sessionProblem`.
