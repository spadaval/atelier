---
schema: atelier.review
schema_version: 3
round: 1
commit: 647fd9e1e57fa090fdb47ad1239d9325e8bba378
reviewers:
- thread:delegated-task:command%3Amcp%3A4b2e3977-7d8d-4674-b43f-6eb4efbdcf4f%3Adelegate-task%3A554094b5-a869-4c3a-a1af-29c0fb26f9d9
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T20:39:06.678868339Z
---

## Summary

Reviewed the complete diff at 647fd9e1e, the four checklist lines, the mission's cutover notes, the installer and CI wiring, and the referenced parity and client code.

- Ran `bun scripts/rehearse.ts` with Rust 0.12.0 and the installed 0.10.0, installing into a new temporary prefix. Every step passed: setup and session hooks, the mission through closure, both workflows and the extension's refusals, Pi's library, the Desk's answer, history without changes, Rust 0.12.0 reading the records and running the hooks, and the expected 0.10.0 refusal.
- Ran the 21 baseline and next-action tests against the recorded answers and again against live Rust 0.12.0. Both runs passed. Compared a read-only mirror of master at dc1b9be12 against both Rust versions: 370 items, four thread statuses and 371 next actions each, with zero differences. `git diff --check` passed.
- Checked the notes' port/drop decisions and documented limitations. The upgrade covers the required installation topics, but its client rollback is incomplete as described below.

PR #417's extension and native Linux/macOS build checks had passed when checked; the ts, controls and evals jobs were still running and darwin-x64 was queued. I did not rerun the full suites, a live Pi or T3 session, a real forge, the service installer on a host, macOS, release publishing or cutover-kit adoption. The rehearsal's Pi check precedes rollback and does not test either extension after restoring Rust.

## Finding 1: Restore the Pi and T3 extensions before rolling back their backends
Recommendation: fix now

`docs/upgrade.md:116-135` restores the Rust CLI and Desk service but leaves the Pi and T3 extensions that upgrade step 5 installed. Those clients require the Bun backends, as lines 72-75 correctly warn. Reinstalling the Desk service from e7d88f83a restores its web app, but does not restore either extension.

I confirmed that Rust 0.12.0 rejects `status --json` with exit 2. With the current Pi extension, `pi-extension/index.ts:56-57` therefore sets standing to null, disabling the reviewer edit guard and record reminders. The Rust Desk's `ItemRow` has no `decisions` field; passing its needs-human row shape to the current T3 extension's `startNote` throws at `t3-extension/src/mission/model.ts:264` on `row.decisions.filter`. Following the rollback as written leaves those clients degraded or broken despite the successful CLI checks.

For conditional approval, add a rollback step before restoring the Rust CLI or service that directs the reader to restore both extensions from e7d88f83a, which still contains their Rust fallbacks: repoint Pi's configured extension directory to that checkout, and build and reinstall the T3 extension from it. Give the commands or link the installation instructions at that revision, and tell the reader to restart Pi and reload/restart the installed T3 extension. The documentation diff alone establishes this fix; no backend or client code change is needed.
