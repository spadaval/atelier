---
schema: atelier.item
schema_version: 3
id: atelier-poa2
title: Let a base whose workflow policy does not parse merge the item that fixes it, and check a branch's policy before it lands
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-27T01:01:32.920Z
---

## Goal

A mistake in `.atelier/workflow.toml` can be undone the ordinary way. Today one
that does not parse, or that names an unknown workflow or setting, stops
every item merge once it is on the base, the item that fixes it included:
`merge` refuses with "the base's workflow policy cannot be read", and
`ATELIER_SKIP` does not pass it. Nothing warns first, because `atelier check`,
pre-commit and `merge` do not read a branch's policy.

Seen in atelier-xusp with the compiled CLI: commit `workflow = ` to the base,
approve an item that empties the file, and merge it. The refusal is in
`ts/packages/delivery/src/merge.ts`, beside `readPolicy`. A wrong address in
`replace` does not do this. A `replace` that is not a list does.

## Ready for review

- [ ] An approved item that puts a broken base policy right merges, and a project's validator that the base names still cannot be escaped by breaking the policy.
- [ ] A branch whose merged tree holds a policy that does not read, or a `replace` that is wrong, is told so before it lands, by the check that already validates records there.

## Scope

`merge`'s reading of the base's policy, and where a branch's own policy is
checked. No change to who may run an extension.
