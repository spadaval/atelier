---
schema: atelier.item
schema_version: 3
id: atelier-mob2
title: Move every tracked repository on the first host to atelier.ts in one pass, and delete the TOML files
status: open
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-sff0
- atelier-sabl
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:55.238Z
---

## Goal

The first host runs the new build, and every repository it serves is on
`atelier.ts` with no TOML policy file left: this repository, the five other
tracked code repositories, and the owner's notes vault. After this the tool
has no memory of the old files, and neither does any tree.

One installed binary serves every repository on a host, so they move
together. `decisions.md`, 4, gives the order: each
repository's one change, which adds `atelier.ts` and deletes its TOML
files, is prepared and reviewed first; then, in one sitting, each is merged
with the released binary, which reads its policy from the base and so can
land the change that removes it, and the new binary and server are
installed. Each clone is unusable between its merge and the install, and
that is fine. How a repository reviews its change is its own lead's
business, under its own rules.

What this owes the Outcome: the **records-untouched** and **host**
criteria, and a converter that is deleted once it has run.

## Ready for review

- [ ] Before any real repository is touched, the Report shows a rehearsal in a scratch repository with the released binary: a change that deletes `config.toml` and adds `atelier.ts` is refused while an old root check fails and merges when it passes, and the new build then gives `status`, a pre-push with no forge, and a listing by the server while the checkout's HEAD still names an older branch.
- [ ] The Report names where the `git bundle create --all` of each of the seven repositories is, taken before the first conversion commit, and shows `git bundle verify` passing for each.
- [ ] A script in `ts/scripts/` writes an `atelier.ts` from a repository's `config.toml` and descriptors, and a test runs it on a copy of each shape found on the host: with and without a forge, with and without checks, with and without components.
- [ ] For each of the seven repositories the Report gives the one commit that replaced its TOML files with `atelier.ts`, and `atelier status` and `atelier check` succeeding on the new build.
- [ ] The host's installed `atelier` and `atelier-server` are built from this item's commit or later, and `atelier-server.service` is active.
- [ ] One item merges in this repository with its merge checks chosen from `atelier.ts`, and `atelier eval` answers in the notes vault. The Report quotes both.
- [ ] `git diff --stat` across each repository's conversion shows nothing under `.atelier/items/` or `.atelier/missions/`.
- [ ] The tests that compared `atelier.ts` with the TOML files are deleted, and the converter is deleted or moved beside the cutover kit, as `decisions.md`, 10, decides.
- [ ] `AGENTS.md`, `docs/product.md` and `docs/upgrade.md` describe a repository with one policy file, and `atelier-oz72` is dropped and `atelier-qnjx` no longer waits on it.

## Scope

In: the converter, this repository's own conversion, the install on the
first host, the coordination of the other six, the documents above.

Out: a second host. The notes vault's commit is made by the programme's
lead. CI in the one other repository that builds `atelier` is changed by
that repository's own item.
