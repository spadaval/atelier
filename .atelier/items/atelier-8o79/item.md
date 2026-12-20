---
schema: atelier.item
schema_version: 3
id: atelier-8o79
title: Search and reopen ordinary Markdown at one approved root with bounded work
status: building
mission: atelier-23pi
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3Acb81ca32-8291-421d-be79-d7b4dd104155
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T00:53:49.345Z
---

## Goal

Find the right saved Markdown draft in a single private workspace
without relying on Git's index or a remembered filename. The same
query must work as soon as a folder appears.

## Ready for review

- [ ] Provide the pinned root and external grant primitives, admission limit and callback sequence in the [reader contract](../../missions/atelier-23pi/decisions.md#pinning-and-release). Demonstrate the same root handle before and after an open or scan, denied post-checks overriding domain errors, rejection of mount changes, and a responsive event loop. Cover the specified exclusions and omissions separately.
- [ ] Exercise the search and guarded open in [the decisions](../../missions/atelier-23pi/decisions.md). Cover a duplicate title, H1 and filename fallback, a partial path, body text, CRLF, Unicode, an untracked ignored directory and a new nested directory.
- [ ] Bound traversal, bytes, time, response size and concurrency. Return useful partial hits and explicit incomplete coverage without leaking excluded names. Demonstrate the limits with a repeatable synthetic measurement.
- [ ] Reject unsafe roots, traversal, linked or moved components, child repositories, sensitive dot paths, hardlinks, special files and change during reads. Test directory replacement, rename, deletion and in-place save during search and open. Neither a stale digest nor a substituted path may open different content.
- [ ] Verify no writes to either Git state or working files, execution of project configuration, persistence or network access. Document the trust boundary and shared descriptor/API changes. Pass relevant Bun tests, typecheck and repository checks.

## Scope

An opt-in read-only library for Linux. Use a caller-selected, already
authorized canonical root. Keep HTTP, grants, shared project discovery
and user interfaces out of this item.
