# Notes

The lead's rulings and reshapings, newest last.

## 2026-12-26: atelier-uhu3 takes the installer's Bash 3.2 finding

The review of atelier-7am6 deferred one finding to atelier-uhu3: the
installer expands an empty `--repo` or `--root` list in a way Bash 3.2
refuses under `set -u`. atelier-uhu3 rewrites the same lines, so its
checklist now holds it, and names the installer test atelier-7am6 added as
the one to complete instead of writing a second.

## 2026-12-26: atelier-926l and atelier-7am6 ran side by side

Both were approved in round 1. atelier-7am6 merged first, and atelier-926l
then conflicted with it in the installer and one document, as the plan
allowed for. Its implementer merged master into it; a base merge after
approval needs no new review.

## 2026-12-26: the rename is live on the first host

atelier-uhu3 merged and `atelier-server.service` replaced
`atelier-desk.service` on the first host, on the same listeners. Before the
swap the old and new executables ran side by side on spare loopback ports
with the host's configuration: 26 read routes, `/api/programs` and its
per-repository read included, gave the same status and body once
`built_from` and `age_seconds` were set aside. The two rollback commands in
`docs/upgrade.md` brought the old unit back in 2 seconds, and the two swap
commands returned to the new one in 4. `state` still names the old cache
directory, as `docs/upgrade.md` advises while a rollback is possible.

## 2026-12-26: atelier-tho0 takes two findings deferred from atelier-t3ky

Both are a few lines in files atelier-tho0 is near, and the lead runs the
restore commands and a manual backup on a host at the end of the mission,
so they should be right by then.

## 2026-12-26: two readings the store's implementer chose

Both stand. A `null` for an optional key of a create gives the default,
where Life on Rails refuses it: the frontend's client never sends null, and
architecture.md says optional keys may be null. A snooze time is stored in
`toISOString()` form; only an imported row keeps the text it arrived with.

## 2026-12-26: a change after approval, read by a second reviewer

atelier-tho0 was approved in round 1, and CI then failed on a test in the
core package that counts open descriptors. The cause was older than the
item: Git's input was handed to `Bun.spawn` as bytes, which Bun keeps in a
descriptor until garbage collection. The fix went into the same branch,
outside the item's Scope. Atelier lets nobody review a change to an
approved item (atelier-3tqy is filed for that), so the lead had a second
reviewer read the diff. It found two faults, both fixed before the merge,
and the item's Report holds them.

## 2026-12-26: atelier-hrym takes two findings deferred from atelier-ue0o

Both are in `card.ts`, which atelier-hrym edits to add `export` and
`import`.

## 2026-12-26: how `atelier card` differs from `lor card`

For whoever switches the agents' skills over. It prints text unless given
`--json`, where `lor card` prints JSON unless given `--md`. An empty list
exits 0, and every refusal exits 1. An unknown flag is refused. The default
origin key is worked out the same way, so an old command run again finds a
card that was moved over.

## 2026-12-26: a check before the close found two faults, and an item for them

All seven items were approved in their first round, each within ten
minutes, by one model. The lead therefore had another family's model check
every criterion and read the riskiest code before closing. It confirmed the
criteria's named checks and found two faults none of the reviews had: the
documented restore goes on when moving the old database aside fails, and a
card write accepts text that SQLite then changes. The mission gets one more
item for both. For a later mission: one model's quick first-round approvals
are worth a second read by another family on anything that holds data.
