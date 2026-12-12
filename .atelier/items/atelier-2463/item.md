---
schema: atelier.item
schema_version: 3
id: atelier-2463
title: Land reviewed work safely with Git, scoped checks and forge integration
status: open
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-svrd
- atelier-6tem
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:38.129976678Z
---

## Goal

Let an agent land a reviewed result safely, locally and through the configured forge.

## Done when

- [ ] Exercise setup, worktrees, branch claims, submit, review, integration and cleanup with real temporary Git remotes and interrupted operations. Keep existing work safe when base or head moves.
- [ ] Run the affected checks on the intended tree using trusted policy. Demonstrate failures for changed requirements, unresolved conditions, conflicts, policy substitution, failed checks and stale CI. Verify a successful retry after the cause is fixed.
- [ ] Exercise the forge adapter with a controlled transport, including head identity, pushes, PR and CI outcomes. Test the assembled workflow from creation to closure and document intentional compatibility differences.
- [ ] Cover atelier-hlvq and atelier-cpfn. Switch root merge checks to tested Bun equivalents before Rust removal, while the old checks can still run. Preserve full CI on active Rust code.
- [ ] Describe the records a branch changes as one typed value (raw status, effective base status and owner for each) and use it for every kind of delivery, backlog and plan branches included. A branch cannot finish another started item or close a newly claimed one, while it may still file, close or drop other records, and the check runs again on fresh refs after the merge checks. A mission branch is refused until the shared plan standing passes, the human's go-ahead included.

## Scope

Use existing credentials only through established project tools. No live changes to external projects for tests.
