---
schema: atelier.item
schema_version: 3
id: atelier-dqn4
title: Let a local reader prove access without adding notes to shared search
status: building
mission: atelier-23pi
labels: []
priority: medium
blocked_by:
- atelier-8o79
implementers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3Afa9acf25-398a-4c2c-b9cd-39ba60ee7b6f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T00:53:51.630Z
---

## Goal

Let a workspace client search and open a private note under a distinct,
revocable local grant. An address, a public Desk connection or access
to a shared project must reveal nothing about private matches.

## Ready for review

- [ ] Follow the [wire contract](../../missions/atelier-23pi/decisions.md#reader-and-wire-contract). Verify grant fingerprints before touching a requested root. Check key metadata on the reader's held root without reading key bytes. Exercise in-flight withdrawal during a failed open, ambiguous fingerprints, and a private-only configuration.
- [ ] Search and open both same-title repositories. Try crossed keys and hits. Compare ordinary Git search and shared Library results against a visible control and the ignored drafts in the same exercise.
- [ ] Implement the separate loopback path, local read proof, request bounds and client types in [the decisions](../../missions/atelier-23pi/decisions.md). Absent configuration enables nothing. Check the authorization before reading a note and before returning data, including during in-flight revocation.
- [ ] Over real HTTP search and open two independent synthetic workspaces. Prove that a bad or crossed proof, disabled or replaced grant, stale hit, untrusted socket, browser request, forwarded request or URL selector cannot reveal private data. Prior shared access still works. No shared operation, listing, public origin, error or log reveals a grant, query, hit or file.
- [ ] Provide repeatable owner setup, check and rollback instructions with fake data. Cover filesystem permissions, key storage and rotation, machine trust, client disposal of results, bounds and remaining risks. Report implementation and verification tradeoffs.
- [ ] Run transport and adjacent public and shared regression suites, the exercise, relevant descriptor checks, both typechecks and repository checks. Include an example consumer request and response without using a real private workspace.

## Scope

Extend Desk and its typed read contract. Reuse the bounded file reader.
No UI, remote service, broadening of Library grants, secrets in a URL,
indexer, write route or changes to the project search index.
