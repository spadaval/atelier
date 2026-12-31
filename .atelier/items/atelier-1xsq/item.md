---
schema: atelier.item
schema_version: 3
id: atelier-1xsq
title: Let respond record that a deferred finding was fixed before its item merged
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T19:15:58.859Z
---

## Goal

When a review defers a finding and the implementer fixes it anyway before
the item merges, nothing can record that. `atelier respond <finding> --fixed
<commit>` refuses it as "not an open fix-now finding", so the finding is
listed by `atelier list --deferred` once the item is done, and someone has
to drop it by hand with a reason that says it was already fixed.

It happened on atelier-lskr on 31 December 2026: review 1-22a2 deferred
three findings, all three were fixed in `5e5ccaa7e` on the branch, `respond`
refused each, and the lead dropped each after the merge.

Either `respond --fixed` takes a deferred finding of an item that has not
merged and settles it, or the refusal says what to do instead. Decide which
by reading how deferred findings are settled today (`docs/product.md`).

## Ready for review

- [ ] A test fixes a deferred finding on an item's branch, records it, merges the item, and finds `atelier list --deferred` does not list it; or a test shows the refusal names the command that settles it.
- [ ] `docs/product.md` says which.

## Scope

In: `respond`, its refusal, the product specification.

Out: any change to what a deferred finding is, or to fix-now findings.
