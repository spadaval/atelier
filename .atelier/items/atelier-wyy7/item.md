---
schema: atelier.item
schema_version: 3
id: atelier-wyy7
title: Refuse a listen address that is not loopback, in the configuration and the installer
status: done
mission: atelier-w6hj
labels: []
priority: high
blocked_by:
- atelier-v01w
- atelier-zhj8
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:44.626Z
---

## Goal

Make loopback the only place `atelier-server` can listen. Its read routes
have no authentication, and the one reason to put them on a network was the
web app, which is gone. After this item a configuration that names any
other address does not load, and the installer has no way to write one.

What this owes the Outcome: `listen` accepts a loopback address only.
`architecture.md` in atelier-w6hj's directory, "Configuration" and "The
installer and the unit", is the contract.

## Ready for review

The lead may sharpen these once atelier-zhj8 has landed.

- [ ] `loadConfig` accepts `127.0.0.1:<port>` and `[::1]:<port>` in
  `listen` and refuses every other address, `0.0.0.0`, `[::]`, another
  `127.` address and a routable one among them. The refusal names the
  address and says the server listens on loopback only. Tests hold each.
- [ ] The default stays `127.0.0.1:3780`.
- [ ] `ts/service/install.sh` refuses `--listen` as it refuses any unknown
  argument, and its usage line and header no longer offer it. A new
  configuration listens on `127.0.0.1:3780`. The installer's test holds
  both.
- [ ] `ts/service/atelier-server.service` and the documents say nothing of
  an address beyond loopback, a tailnet, or a start that fails until one
  exists. The unit keeps `Conflicts=atelier-desk.service` and `UMask=0077`.
- [ ] The loopback checks in `handle` for `/api/programs` and the cards
  paths are unchanged. Every test that named a listener beyond loopback in
  a configuration (`programs.test.ts`'s helper and the cards API's
  "listener that is not loopback" test are two; the Report lists all it
  found) now passes the bound address to `Desk.handle`, and asserts what it
  asserted before. The guard control "card routes on a loopback listener
  alone" still fails without its guard, and `bun test/controls.ts` passes.
- [ ] `docs/architecture/server.md` and `docs/upgrade.md` say a host whose
  `listen` names a network address must take it out before it upgrades, and
  that a frontend on another machine reaches the server through T3 Code's
  tunnel.
- [ ] atelier-kt87's test passes with no assertion changed.
- [ ] `CHANGELOG.md` says so.

## Scope

In: `ts/packages/server/src/config.ts` and its tests, the harness of each
server test that built a network listener, `ts/service/` and the
installer's test, and the documents named.

Not in: the Host check and the `hosts` key, which stay; `read_origins`; any
route.

Delivered on atelier-z5cd's branch, in commits of its own, and reviewed there
with it (atelier-w6hj's `decisions.md`, "Pace, 30 December 2026"). It has no
branch, and the lead closes it with that merge as its result.

## Report

Delivered on atelier-z5cd's branch in commits of its own and reviewed there with it, one round, approved with no findings. Merged to master at 519995437197 (pull request 522). atelier-z5cd's Report answers each Ready for review line of this item under a heading of its own.
