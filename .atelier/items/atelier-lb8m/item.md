---
schema: atelier.item
schema_version: 3
id: atelier-lb8m
title: "On the first host: install the final build, clear its configuration of what was removed, and remove the old atelier-desk install"
status: done
mission: atelier-w6hj
labels: []
priority: high
blocked_by:
- atelier-v01w
- atelier-kvsh
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:47.929Z
---

## Goal

Bring the first host to the final build and remove what the mission retired
from it. The lead does this itself, after every other item has merged; no
implementer or reviewer is given it, and it has no branch. It is closed
with `atelier publish close atelier-lb8m "<result>"`, and the mission's
Result holds the evidence.

This is the one item with steps a revert of the repository does not undo:
it deletes `private-notes.json`, `library-projects.json` and the old
`atelier-desk` install, and with them the way back to
`atelier-desk.service`. Sumeet's direction of 26 December 2026 covers it
once atelier-v01w is done (atelier-w6hj, Authority).

`architecture.md` in atelier-w6hj's directory, "The first host", has the
before and after, the evidence directory and the order.

## Ready for review

Nothing here is reviewed before it is done; the check of the assembled
mission before its close reads the result. In order:

- [ ] A card backup is taken with `atelier-server backup`, and `atelier
  card export` is saved, before anything changes.
- [ ] The evidence directory exists under `~/.cache/graia-evidence/`, mode
  `0700`, holding `private-notes.json`, `library-projects.json`, every
  configuration file this item changes or removes, and the old unit file.
  The bundles of the line below join them before anything is deleted.
- [ ] The build installed before the mission and the final build ran side
  by side on two spare loopback ports, each from a throwaway copy of the
  configuration with scratch `state`, `data` and token paths, fetching off
  and `listen` set to its one spare port. The final build's copy leaves out
  the removed keys, which that build would refuse. Every GET in "What the
  frontend calls" gave the same status and JSON from both once
  `built_from`, `age_seconds` and the three fields were set aside.
- [ ] The live configuration names no removed key, listens on loopback
  only, answers to loopback's names only, and holds no path in an
  `atelier-desk` directory. `news.json` is in the new state directory.
- [ ] `ts/service/install.sh` installed the final build, and
  `atelier-server.service` is active on that commit.
- [ ] Port `3780` is bound on loopback and on no other address.
- [ ] Every GET in "What the frontend calls" answers 200 from the live
  server when framed as the tunnel frames it, and a card route answers 200
  with the token and 401 without.
- [ ] The card export after the install equals the one saved before it.
- [ ] Every Git repository under the old and the new state directory was
  found, wherever it sits, and checked for commits reachable from a ref,
  `HEAD` or a reflog that no branch of its remote holds. Each one that held
  any is saved as a bundle in the evidence directory, `git bundle verify`
  passes on it, and a scratch clone of the bundle shows every such commit.
  The result lists each repository and what was found.
- [ ] Only then: the old unit file, the `atelier-desk` executable on
  `PATH`, `~/.config/atelier-desk/`, `~/.local/share/atelier-desk/`,
  `~/.cache/atelier-desk/` and the installed web app under
  `~/.local/share/atelier-server/` are removed, and with them the two JSON
  files. A list of what was deleted, with sizes and checksums, is in the
  evidence directory.
- [ ] The mission's Result records each line with the command that showed
  it, and no host name, address or home path.

## Scope

The first host's `atelier-server` install and the old `atelier-desk`
install. Not in: T3 Code, which is never restarted; the frontend's
checkouts and services; Life on Rails; any other host; anything else on the
host that this record does not name.

## Report

The first host runs the final build, e36794a426d4, as atelier-server.service on 127.0.0.1:3780 and no other address. Before the install: a card backup and an export of 5 cards; the old configuration directory, both JSON files, each changed configuration file and the old unit copied to the dated 0700 evidence directory, checksums equal; the installed build (bfa7ec09888b) and the final build side by side on two spare loopback ports gave the same status and JSON for all 18 frontend GETs. After it: the 18 GETs answer 200 whole from the live server in the tunnel's framing, a card route answers 401 without the token and atelier card list works with it, the export is byte for byte the one saved before, and the seven removed routes answer 404. The old state directory held five clones and no other repository. Each had one commit on a branch that its remote holds on none, and 65 to 2,524 commits no ref reaches; all five were saved as self-contained bundles that git bundle verify accepts, and a scratch clone of each showed every listed commit. Only then were the old unit, the atelier-desk executable, its three directories, the installed web app and the two JSON files removed: 32,878 files, listed with size and checksum in the evidence directory. The mission's Result has each command.
