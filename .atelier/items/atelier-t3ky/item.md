---
schema: atelier.item
schema_version: 3
id: atelier-t3ky
title: "Give atelier-server a durable SQLite store for follow-up cards: migrations, transactional writes, a nightly backup and a tested restore"
status: open
mission: atelier-5t88
labels: []
priority: high
blocked_by:
- atelier-uhu3
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:07:29.655Z
---

## Goal

Give `atelier-server` somewhere durable to keep follow-up cards. Today its
only state directory is under `~/.cache`. Add a SQLite database under a data
directory, the card operations on it, a nightly backup and a restore that is
tested, so the later items only have to put HTTP and a CLI in front of
operations that are already proven.

This is the walking skeleton of the cards work: the server opens the
database when it starts, and the operations are tested directly.

## Ready for review

- [ ] The configuration key `data` names the data directory, defaulting to
  `~/.local/share/atelier-server`. A `data` inside the user's cache
  directory is refused when the configuration loads. An existing
  configuration without the key still loads.
- [ ] At start the server creates or opens `<data>/atelier-server.sqlite` in
  WAL mode with the settings in `.atelier/missions/atelier-5t88/architecture.md`, "The store", and applies the
  migrations in order. Tests cover a fresh database, one at an older
  version (migrated, with a backup written first), and one at a newer
  version (refused and left unchanged).
- [ ] If the database cannot be opened, the server starts and its existing
  routes answer as before. A test holds it.
- [ ] The card operations (create, list, get, state, snooze, reply,
  delivered) behave as "Operations" says, each write in one transaction.
  Tests cover each rule there, including every repeat that must change
  nothing, each refusal, the 200-card cap that never hides an open card,
  and ordering by instant across rows whose stored offsets differ.
- [ ] A write that fails part-way leaves the row as it was. A test forces
  the failure.
- [ ] The server writes a backup as "Backup and restore" says: soon after
  start when the newest is more than a day old, then daily, keeping the
  newest 14, with no partly written file ever carrying a backup's name.
  Tests set the clock.
- [ ] `atelier-server backup --config <file>` writes one backup and prints
  its path, beside a running server.
- [ ] The restore test backs up a database holding a card with a reply that
  is recorded and not delivered, restores it into a fresh data directory by
  the steps the document gives, and finds the card and reply the same; the
  delivery with the same `reply_id` settles it once, a repeat changes
  nothing, and another `reply_id` is refused.
- [ ] A test kills a running server with `SIGKILL` after a reply write has
  returned, restarts it on the same data directory, and reads the reply.
- [ ] `docs/architecture/server.md` describes the data directory, the
  database, the backups and the restore steps. `CHANGELOG.md` notes the new
  key.
- [ ] No table but `follow_up_card` exists.
- [ ] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

The store, the operations and the backup, in `ts/packages/server/`. No HTTP
route and no CLI command for cards: `atelier-tho0` and `atelier-ue0o` add
them. No import or export: `atelier-hrym`. The schema must hold what
"Card rows" says, timestamps as text included, since the import depends on
it. Tests use temporary directories only. Say in the Report if a runtime
dependency is added and why.
