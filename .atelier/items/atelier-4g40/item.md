---
schema: atelier.item
schema_version: 3
id: atelier-4g40
title: Build an Atelier frontend for the official T3 desktop with Desk-backed project and thread navigation
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 7165f3a4-8e46-43ed-86cf-82ff587314d7
ready: null
trivial: null
caused_by: null
created_at: 2026-12-17T15:33:06.387Z
---

## Goal

Run Atelier in the official desktop's custom frontend slot. Keep the T3 backend and the Desk authority for writes. Build on a pinned official web checkout with small source patches, no injection or private runtime discovery.

## Ready for review

- [x] The pinned web app builds into a selectable folder without tracking upstream sources. Document install, compatibility, update and recovery.
- [x] Desk exposes only explicitly opted-in, bounded integration reads across origins. Test positive and negative paths and keep actions same-origin.
- [x] A user can configure Desks, follow project and thread context, see waiting work, open projects and missions, and navigate records and linked threads.
- [x] Chat references and draft suggestions work without mutating T3's rendered DOM or sending prompts. Automated checks exercise behavior and a packaged build.

## Scope

Add t3-frontend/, the Desk read boundary, related tests, build and CI documentation. Use a dedicated Atelier workspace, local preferences and manual updates. Keep the existing extension available during validation. Exclude changes to the installed desktop, running Desk instances, user settings and release publication.

## Report

The experimental frontend lives in t3-frontend/. The build pins Nightly
0.1.17-nightly.20261217.6373, checks the archive and applies two patches.
A native sheet keeps Atelier separate from T3's existing panels. Project,
mission and thread pages share React source with the old extension. Inbox
and record actions stay in Desk frames. Chat links use T3's Markdown tree,
and composer suggestions recheck the active draft and never send it.

Desk reads default to off. Nightly removes Origin from main-window requests.
With the desktop origin explicitly configured, Desk returns that exact grant
on eligible GETs even without Origin. No wildcard or credential grant is
involved. Browser access controls do not authenticate network clients.

Local checks passed for the web typecheck, 10 unit and 6 Chromium tests,
production web build and install into a fresh staging folder. Both legacy
extension typecheck and build passed. Desk passed 32 config and handler
tests and the three new negative controls. An isolated Electron 44.12.2
window using the same scheme and header policy could read a fixture Desk
with the opt-in and failed to fetch from a second default Desk.

Browser tests use fixtures. No live profile, account, Desk settings or
active frontend changed. Test live actions, sign-in and desktop recovery
before a release. The README covers setup, version checks and rollback.

### Responses

- 1-jin1.1: fixed in 85a220e6d5e4f5584b5533763ea295b892e9eb8d
- 1-jin1.2: fixed in 882cac718c59e82d9e1ad23245100b44548adb0e
- 1-jin1.3: fixed in a986ee60fbe60f6ef583fd1c0e5114ef722d0b0d
