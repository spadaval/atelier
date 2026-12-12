---
schema: atelier.item
schema_version: 3
id: atelier-kw1a
title: Give gardeners history and change analysis with evidence they can inspect
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-svrd
implementers:
- thread:delegated-task:command%3Amcp%3Adfd0b7ae-c174-43ae-9944-4cf45f5aac28%3Adelegate-task%3A094e2adf-784d-4e90-a5f3-eabe5a4705ea
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:40:13.665538794Z
---

## Goal

Let a gardener trace a pattern in past work back to concrete examples and decide where an investment would pay off, with evidence another agent can check. The spike's survey showed the shape: changed paths counted once per item, with an item that needed repeated review to inspect and a comparable one that went smoothly.

## Done when

- [ ] `atelier-next` reports, from merged items and their reviews, which paths and components changed most often, how many of those items needed more than one review round, and for each an item to inspect and one to compare, with the revisions they were read at.
- [ ] The analysis is exercised on this repository's real history and on a disposable repository with known answers, including a control where frequency alone would wrongly implicate a file.
- [ ] A gardener can turn a finding into follow-up through existing items (filing one with the evidence, or naming an open item it bears on), with no new record type.

## Scope

Reading only. Ships through the `latest` workflow's gardening brief from atelier-7wah, or on its own if that lands later.
