---
schema: atelier.item
schema_version: 3
id: atelier-hrym
title: Export every card, and import a complete export of the old follow_up_card table by id with every value kept exactly
status: building
mission: atelier-5t88
labels: []
priority: high
blocked_by:
- atelier-ue0o
implementers:
- thread:delegated-task:command%3Amcp%3A5229dde9-6aca-49bf-b04a-a07d3ae6243c%3Adelegate-task%3A5e673072-4674-427d-bd45-93dd8257f078
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:07:34.370Z
---

## Goal

Make it possible to move every live card from LoR's Postgres table into
`atelier-server` and prove nothing changed on the way. The second step of
the programme exports the table to a file, imports that file here, exports
again from here, and compares the two row for row. So the import must keep
each id and each value exactly, timestamps to the character, and must be
safe to run twice.

## Ready for review

- [ ] `GET /api/v1/cards/export` and `atelier card export` write every row
  in the format of `.atelier/missions/atelier-5t88/architecture.md`, "The export and import file", with no cap.
  A test exports more than 200 settled cards.
- [ ] `POST /api/v1/cards/import` and `atelier card import <file>` load a
  file in that format in one transaction and report how many rows were
  imported and how many were already present.
- [ ] A test imports rows written as Postgres's `row_to_json` prints them:
  timestamps with six fractional digits and an offset that is not UTC, a
  null `origin_key` on two rows, a reply waiting for delivery, a settled
  card, a snoozed card, and `links` with entries. The export then holds
  each row equal to the imported one, value for value, timestamp strings
  character for character.
- [ ] After that import, the cards API shows the same cards with timestamps
  in `toISOString()`'s form, in the right order by instant, and the waiting
  reply can be delivered once.
- [ ] Importing the same file again imports nothing and changes nothing.
- [ ] A file with a row whose `id` is stored with different values, or
  whose `origin_key` is stored under another `id`, changes nothing, answers
  `import-conflict`, and names the row. A file with a malformed line, a
  missing or unknown key, or a value the table would not hold changes
  nothing and names the line.
- [ ] `atelier card import --verify <file>` changes nothing, exits zero
  when the store holds exactly the file's rows, and otherwise exits
  non-zero naming each row that is missing, differs, or is stored and not
  in the file.
- [ ] The export and import routes follow the same token and loopback rules
  as the other card routes, and the tests show it. The export answers
  `application/x-ndjson; charset=utf-8` with a `Content-Length`, and an
  empty body when there are no cards. The import accepts a body up to
  64 MiB and refuses a larger one with 413. `import`, `import --verify` and
  `export` need no thread.
- [ ] `docs/architecture/server.md` documents the file format completely
  enough for another repository to write it: the keys, each value's type,
  the timestamp form, what equality means, and the import's rules.
  `CHANGELOG.md` notes the commands.
- [ ] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

- [ ] Two findings deferred from atelier-ue0o's review are fixed here, in
  the file this item edits: a global option before `card`, or `--thread`
  between `card` and its subcommand, reaches the card command instead of an
  error that says `card` is no command (1-ft8s.1); and `card add` with
  `--project` or `--root` works where `git` is not on `PATH` (1-ft8s.2).
  Each has a test.

## Scope

The two routes in `ts/packages/server/` and the two commands in
`ts/packages/cli/`. Not the program that exports LoR's table: that belongs
in LoR's repository, and this item documents what it must write. No real
card is imported by this item.
