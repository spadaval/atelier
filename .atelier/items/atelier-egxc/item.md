---
schema: atelier.item
schema_version: 3
id: atelier-egxc
title: Show whether JSON guidance comes from an anchored base
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T06:54:03.281948659Z
---

## Goal

Let consumers of JSON guidance distinguish a base named by the clone or its remotes from one named only by the checkout. The text commands already disclose that distinction, but their JSON responses omit it.

## Done when

- [ ] `guide --json`, `guide <address> --json` and `brief <id> --json` expose whether the base is anchored and, when it is not, the reason already shown in text. This also works when no project extension is declared or trusted.
- [ ] A regression test reads project guidance without an external base anchor, then records only `atelier.base` and reads it again. Each JSON response distinguishes the two states while preserving its guidance and successful exit status.

## Scope

The base provenance in JSON guidance and its regression coverage. Validation and extension execution keep their existing guards.

## Evidence

Round 4 of atelier-svrd, finding 5. In `ts/packages/cli/src/workflow.ts:100`, `baseNote` contains the warning, but the JSON objects at lines 109, 113 and 125 omit it. In a temporary repository with project guidance and no extension, all three JSON responses were byte-for-byte identical before and after recording `atelier.base=master`.

## Report

Fixed in atelier-7wah: guide, guide <address> and brief with --json give base { branch, tip, anchored, reason? }; anchored is false, with the reason, when only the checkout named the base. Test: the atelier-egxc block of ts/packages/workflow/test/moments.test.ts reads all three before and after recording atelier.base.
