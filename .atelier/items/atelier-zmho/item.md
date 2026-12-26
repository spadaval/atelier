---
schema: atelier.item
schema_version: 3
id: atelier-zmho
title: Rewrite the Agent Factory skill for the Bun tool's commands once hosts run it
status: open
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-pm0z
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:37.130200414Z
---

## Goal

Give existing users of the linked skill a working route to the installed
Bun CLI while the portable guides are built. Keep the transition reversible.

## Ready for review

- [ ] Existing invocations find the selected workflow and project guidance through the installed tool. Tracking instructions are confined to configured repositories. Until the installed CLI can read guides elsewhere, a scratch task still proceeds without tracker steps.
- [ ] Check the actual commands in the entry point, default guidance and this repository's AGENTS.md against the supported Bun tool. Cover planning, item submission, review and disagreement. A regression case catches a refused form such as submitting a mission as an item.
- [ ] Resolve the obsolete `atelier-next` entry point. Keep fresh-thread launch advice and the reviewer's scales reachable. Preserve the files the build imports until their consumers move.

## Scope

This is the small discovery bridge from the original item. Keep it usable
on the current home installation, including the default workflow baked into
that binary. Verify in an isolated copy before switching any shared link.
The last item retires discovery by skill. The older work installation
remains on its own version.
