---
schema: atelier.item
schema_version: 3
id: atelier-mob2
title: Move every tracked repository on the first host to atelier.ts in one pass, and delete the TOML files
status: building
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-sff0
- atelier-sabl
implementers:
- thread:delegated-task:command%3Amcp%3A4f232f61-3707-4022-a982-63c612b35eaa%3Adelegate-task%3A436e264b-e62e-4ed7-915f-1db1550eac99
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

What this owes the Outcome: the **records-untouched** criterion, a
converter, and everything the cutover needs ready before the sitting.
This item's own merge is this repository's conversion, so its Report is
written before the cutover happens. What can only be seen afterwards, the
**host** criterion, is the lead's to check and write in the mission's
Result.

Everything before the sitting is done now, and the item then waits approved
and unmerged: its own merge is this repository's conversion, which belongs
to the sitting. The sitting waits for one answer from the owner, whether his
work host's older binary reads any repository this converts (`decisions.md`,
10). The other question it waited on, whether the tool may run a branch's
own `atelier.ts`, is decided (`decisions.md`, 2).

## Ready for review

- [ ] Before any real repository is touched, the Report shows a rehearsal in a scratch repository with the released binary: a change that deletes `config.toml` and adds `atelier.ts` is refused while an old root check fails and merges when it passes, and the new build then gives `status`, a pre-push with no forge, and a listing by the server while the checkout's HEAD still names an older branch.
- [ ] The Report names where the `git bundle create --all` of each of the seven repositories is, taken before the first conversion commit, and shows `git bundle verify` passing for each.
- [ ] A script in `ts/scripts/` writes an `atelier.ts` from a repository's `config.toml` and descriptors, and a test runs it on a copy of each shape found on the host: with and without a forge, with and without checks, with and without components.
- [ ] This item's branch deletes this repository's `.atelier/config.toml` and its two descriptor files, and the tests that compared them with `atelier.ts`. The build under test passes `atelier check` on the branch.
- [ ] For each of the six other repositories the Report names the prepared, reviewed change that replaces its TOML files with `atelier.ts`, ready to merge in the sitting, and shows the new build passing `atelier check` on that change. A private repository is named by its slug only.
- [ ] The Report gives the order of the sitting as commands: merge each prepared change with the released binary, install the new `atelier` and `atelier-server`, run `atelier trust` in each clone, and the checks of the mission's **host** criterion.
- [ ] The converter is moved beside the cutover kit, as `decisions.md`, 10, decides.
- [ ] `AGENTS.md`, `docs/product.md` and `docs/upgrade.md` describe a repository with one policy file, and `atelier-oz72` is dropped and `atelier-qnjx` no longer waits on it.

## Scope

In: the converter, this repository's own conversion, the install on the
first host, the coordination of the other six, the documents above.

Out: a second host. The notes vault's commit is made by the programme's
lead. CI in the one other repository that builds `atelier` is changed by
that repository's own item.
