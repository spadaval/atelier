---
schema: atelier.review
schema_version: 3
round: 1
commit: 1df9234e56d70d79d128b65fc8d55254dfedac48
reviewers:
- 7165f3a4-8e46-43ed-86cf-82ff587314d7/01a284e4-dd21-7fe1-bd14-bab48f5132fb
model: null
verdict: approve
created_at: 2026-12-17T16:45:29.532Z
---

## Summary

Complexity: medium. Two clients, their release machinery, CI routing and
component selection change together.

Value: high. The fork can own the web app directly once the duplicate
clients and their build paths leave this repository.

Risk of merging it: medium. Desktop users need the fork available before
the old installation path disappears. The Desk service stays unchanged.

I reviewed master...1df9234e56d7 and verified that the Desk implementation,
API types, Pi extension and workflow skills have no diff. The routing
fixtures passed. `atelier check` validated three descriptors. All nine Bun
tests in dogfood.test.ts and contract.test.ts passed, including the check
that CI and the component map agree.

I identified the Vite listener running from the fork's own apps/web on
127.0.0.1 port 5734. Its AppSidebarLayout imports and renders the migrated
AtelierProvider, and the provider serves its imports from /src/atelier/.
Neither old client directory is present here. I did not repeat the browser
suite. The linked remote fork/main at daaeedc1a8ba still lacked the new
directory during review. The implementer is publishing it separately and
will verify the destination before merging Atelier.

## Finding 1: Useful: Two active references still describe the old component map and client

Recommendation: defer

AGENTS.md line 146 says four subsystems have descriptors, while
`atelier check` and the tracked files show three. The Desk contract
description in ts/README.md line 1515 still names the T3 extension as
a current reader. Remove the hard-coded count and name the fork there.
The checkout and service instructions already point to the right owners.
