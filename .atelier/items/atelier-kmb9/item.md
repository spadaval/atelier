---
schema: atelier.item
schema_version: 3
id: atelier-kmb9
title: Decide whether the Desk's go-ahead and stop need a confirmation a local agent cannot produce
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:43:09.647131010Z
---

## Goal

Decide whether the human's go-ahead for a plan and a stop from the Desk need a confirmation that an agent on the same host cannot produce. Today, on a single-user host, any local process that can reach the Desk on loopback, or run the CLI with `--thread human`, can record the human's go-ahead or a stop. The Desk's header and `Origin` checks keep out browsers and other sites, not local agents (atelier-c63p).

## Done when

- [ ] The human has chosen one of: keep the trust model as it is, a confirmation out of band (for example a code sent through `[notify]` that the human types back), or a secret held where agents cannot read it (for example a credential in a browser or OS keyring the agents' user cannot open). The choice is recorded with what each option costs: setup on each host, what an agent could still do, and what it changes in the CLI, the Desk and the T3 extension.
- [ ] If the choice changes anything, a follow-up item is filed for it.

## Scope

A decision with its costs. Building the chosen confirmation is a later item.

## Report

Moot since atelier-6bt0: plans have no go-ahead to forge, and an answer or a stop from the Desk is a commit a revert undoes. The trust model stays as it is, with no confirmation step.
