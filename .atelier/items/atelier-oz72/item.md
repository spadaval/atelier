---
schema: atelier.item
schema_version: 3
id: atelier-oz72
title: Enable components = true in atelier/.atelier/config.toml after host and CI binary rollout
status: open
mission: null
labels:
- needs-human
priority: medium
blocked_by:
- atelier-8zsg
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:19:29.257385876Z
---

## Goal

After mission `atelier-8sic` closes and the updated `atelier` binary is installed on the home and work hosts (and pinned CI revisions such as `astromech` are upgraded), enable `components = true` in `atelier/.atelier/config.toml` so `atelier` runs its dogfooded in-tree `atelier-component.toml` descriptors live on `master`.

## Done when

- [ ] Updated `atelier` binary from `atelier-8sic` (or its closing release) is installed on home and work hosts, and `atelier-desk` / pinned CI binaries reading `atelier` are upgraded so no older binary refuses `components = true`.
- [ ] `components = true` is added to `.atelier/config.toml` in `atelier` (and any redundant root `[[merge_check]]` migrated if superseded by component descriptors), verified with `atelier check`, `atelier affected`, and a live item merge.

## Scope

In: `.atelier/config.toml` (and host rollout verification).
Out: Replacing `scripts/ci-jobs.sh` in `.github/workflows/ci.yml` unless explicitly decided separately.
