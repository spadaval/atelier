---
schema: atelier.item
schema_version: 3
id: atelier-zmho
title: Match the linked skill and checklist to the installed Bun commands in one pass
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa30f5e34-8089-4fbc-866f-3b46e89e6557%3Adelegate-task%3Aa01ccb83-5a97-4cdf-8c18-e83af322ff5e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:37.130200414Z
---

## Goal

Give existing users of the linked skill a working route to the installed
Bun CLI while the portable guides are built. Keep the transition reversible.

## Ready for review

- [ ] Before touching linked files, check the installed binary and pin the shared home link to a matching copy outside the checkout. Save the previous link and a restorable binary and skill pair. Verify both clients still see the original text across a disposable source edit.
- [ ] Use `Ready for review` for new records across the four roles, garden and backlog. Preserve legacy `Done when` reads. Check the compiled defaults and both record formats. Run `evals/agent-factory/test.sh` with the Bun binary and `atelier check`. Keep historical fixtures and review advice intact.
- [ ] Existing invocations find the selected workflow and project guidance through the installed tool. Tracking instructions are confined to configured repositories. Until the installed CLI can read guides elsewhere, a scratch task still proceeds without tracker steps.
- [ ] Check the actual commands in the entry point, default guidance and this repository's AGENTS.md against the supported Bun tool. Cover planning, item submission, review and disagreement. A regression case catches a refused form such as submitting a mission as an item.
- [ ] Remove the obsolete `skills/atelier/SKILL.md` entry for `atelier-next` after checking callers. Keep fresh-thread launch advice and the reviewer's scales reachable. Preserve the files the build imports until their consumers move.

## Scope

This is the small discovery bridge from the original item. Keep it usable
on the current home installation, including the default workflow baked into
that binary. Test the bridge in isolation, then point the shared link
at a verified snapshot of the bridge. Preserve the prior pair for rollback.
Keep the live target independent of the checkout.
The last item retires discovery by skill. The older work installation
remains on its own version.
