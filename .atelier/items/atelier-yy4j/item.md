---
schema: atelier.item
schema_version: 3
id: atelier-yy4j
title: Delete the Desk's three T3-only pages once the release that draws them natively is installed
status: dropped
mission: atelier-osel
labels: []
priority: medium
blocked_by:
- atelier-ut89
- atelier-9l8h
- atelier-wvst
implementers: []
ready:
  by: 'sumeet, in conversation on 2026-11-17: looks good, start up a lead'
  at: 2026-11-17T21:31:50.834606783Z
trivial: null
caused_by: null
created_at: 2026-11-17T19:28:10.550247610Z
---

## Goal

Leave one drawing of each view. Once the extension draws the mission page,
This thread and the project home itself, the Desk's copies are dead code and
the messages only they used are dead contract.

## Done when

- [ ] An extension release that holds the three native pages exists, and this host's T3 Code runs it. The implementer checks that; nobody has to say so.
- [ ] `desk/src/pages/MissionControl.tsx`, `ThisThread.tsx` and `ProjectHome.tsx` are deleted with their routes in the app, their styles and their tests. The Desk's JSON reads stay, because the native pages call them through the loader: `/api/history`, `/api/checks`, `/api/roadmap`, `/api/thread`, `/api/ties`, `/api/motion` and the missions list.
- [ ] The host contract loses what only those pages used: `desk:resized` and `host:thread`. `useFollowThread` in `desk/src/components/Shell.tsx`, which sends a frame to `/t` on `host:thread`, is deleted with it, so no remaining frame can be sent to a page that is gone.
- [ ] The Desk answers `/embed/mission/...`, `/embed/t` and `/embed/home/...` as it answers an unknown page.
- [ ] An item's page and the inbox still open framed in T3's panel, with the host's theme and with thread links that open in T3. `pnpm e2e` and `node run-tests.mjs` pass.
- [ ] `docs/product/desk.md` and `docs/architecture/desk.md` say that no page of the Desk is made only for T3 Code, and list the contract's messages that remain.

## Scope

In: `desk/`, `t3-extension/`, `docs/product/desk.md`, `docs/architecture/desk.md`.

Out: the Desk's other embedded pages and the rest of the host contract.

## Context

An installed extension older than the native pages frames these three Desk pages, and This thread is beside every thread. Deleting them before the installs are updated would blank that panel, so the lead cuts a release once atelier-ut89, atelier-9l8h and atelier-wvst have merged (the extension's `README.md`, "Updates", says how), and this item waits for the human to install it.

## No longer waits on a person (2026-12-24, atelier-6bt0)

The extension left this repository for the T3 Code fork (atelier-ddsy), where `apps/web/src/atelier/` draws the mission page, This thread and the project home. Check that the installed T3 Code is a build of that fork, then delete the Desk's copies. A revert brings them back. The lines naming `t3-extension/` no longer apply.

## Report

Dropped: The standalone Desk web app is being retired (the human's direction of 2026-12-26, mission atelier-5t88): all of desk/ is deleted once the T3 frontend has switched over, these three pages with it, so deleting them separately is wasted work.
