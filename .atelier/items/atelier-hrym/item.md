---
schema: atelier.item
schema_version: 3
id: atelier-hrym
title: Export every card, and import a complete export of the old follow_up_card table by id with every value kept exactly
status: approved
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

- [x] `GET /api/v1/cards/export` and `atelier card export` write every row
  in the format of `.atelier/missions/atelier-5t88/architecture.md`, "The export and import file", with no cap.
  A test exports more than 200 settled cards.
- [x] `POST /api/v1/cards/import` and `atelier card import <file>` load a
  file in that format in one transaction and report how many rows were
  imported and how many were already present.
- [x] A test imports rows written as Postgres's `row_to_json` prints them:
  timestamps with six fractional digits and an offset that is not UTC, a
  null `origin_key` on two rows, a reply waiting for delivery, a settled
  card, a snoozed card, and `links` with entries. The export then holds
  each row equal to the imported one, value for value, timestamp strings
  character for character.
- [x] After that import, the cards API shows the same cards with timestamps
  in `toISOString()`'s form, in the right order by instant, and the waiting
  reply can be delivered once.
- [x] Importing the same file again imports nothing and changes nothing.
- [x] A file with a row whose `id` is stored with different values, or
  whose `origin_key` is stored under another `id`, changes nothing, answers
  `import-conflict`, and names the row. A file with a malformed line, a
  missing or unknown key, or a value the table would not hold changes
  nothing and names the line.
- [x] `atelier card import --verify <file>` changes nothing, exits zero
  when the store holds exactly the file's rows, and otherwise exits
  non-zero naming each row that is missing, differs, or is stored and not
  in the file.
- [x] The export and import routes follow the same token and loopback rules
  as the other card routes, and the tests show it. The export answers
  `application/x-ndjson; charset=utf-8` with a `Content-Length`, and an
  empty body when there are no cards. The import accepts a body up to
  64 MiB and refuses a larger one with 413. `import`, `import --verify` and
  `export` need no thread.
- [x] `docs/architecture/server.md` documents the file format completely
  enough for another repository to write it: the keys, each value's type,
  the timestamp form, what equality means, and the import's rules.
  `CHANGELOG.md` notes the commands.
- [x] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

- [x] Two findings deferred from atelier-ue0o's review are fixed here, in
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

## Report

A complete export of Life on Rails' cards can be moved here and checked:
`atelier card import <file>` stores it whole or not at all,
`atelier card export` writes every card back, and
`atelier card import --verify <file>` compares the two. No real card was read
or imported, and nothing was sent to the live server.

### Where the export script and architecture.md disagree

Nothing has to change for rows that Life on Rails' own server wrote. Its
table is looser than architecture.md, though, so a row edited by hand in SQL
could hold a value the import refuses. The import then names the line and
stores nothing. Four differences:

- **`source`.** Its table has no check on it. architecture.md, and the table
  here, take only `agent` and `settle`. Its server writes only those.
- **`links`.** Its column takes any JSON. Here it must be a list of
  `{ label, url }` with nothing else in an entry. Its server drops other keys.
- **Dates.** Its columns take `infinity`, years BC and years past 9999, which
  Postgres prints in no ISO 8601 form (`"0044-03-15T00:00:00+00:00 BC"`). They
  are refused.
- **UUIDs, settled here.** Its columns take any 128 bits, while atelier-t3ky's
  check took only RFC 9562's versions. I widened the check, so any lower-case
  UUID that Postgres prints imports, and such a card can be read and changed.
  A new reply's `reply_id` may therefore be of any version too.

One thing for the comparison at the cutover: compare JSON values, as
`--verify` does, and not text. Postgres prints a link's `url` before its
`label` with a space after each colon, and the export here does neither.

### Choices the plan left open

- The import has no length limits, though a create has: the file is what was
  stored. Half a surrogate pair is refused, because SQLite would change it.
- A line that is not JSON is `bad-json`; any other fault in a line is
  `bad-input`. No message quotes a value or an unknown key, since a caller may
  have put the token there.
- A row repeated in one file with equal values counts as present.
- `--verify` prints its list on standard output and exits 1. A difference is
  named with its columns and never its values.
- A card changed after its import (settled, say) makes the same file conflict.
  So import again only before anyone uses the cards.
- `--repo` and `--at` before `card` reach it too (1-ft8s.1). It has neither
  option, and says so.

### Evidence

Run one at a time, on Linux with Bun 1.5.0; the first three rows also with
CI's 1.4.5:

| Check | Result |
| --- | --- |
| `packages/server/test/cards-file.test.ts` (new) | 15 pass |
| `packages/server/test/cards-api.test.ts` | 37 pass |
| `packages/cli/test/card.test.ts`, on the built executable | 27 pass |
| `cards`, `store`, `restore`, `config`, `contract` and `no-desk-dependency` tests of the server; `cli`, `forms`, `open`, `dogfood` and `public-files` of the CLI | 0 fail |
| `bun run typecheck`, `bun run build` | exit 0 |
| The 11 guards added to the two `controls.ts`, and 3 whose text changed | each caught in 3 of 3 runs |
| 60,000 cards, 53 MiB, through the built executables | import 1.5 s, export 0.8 s, the server's memory at most 645 MiB of the unit's 1 GiB |

The two fixtures are what Postgres 18 printed for four made-up rows. I started
a throwaway Postgres on a private socket, created the table with Life on
Rails' migration and ran the script's own statement, in UTC and in a zone at
`+05:30`. The script itself was not run.

Not run here: the full suites and the older guards, which are CI's. CI had not
run when this was written, so the last half of the `bun run typecheck` box
rests on the pull request's checks.

### The deferred finding, fixed after approval

1-27a1.1 is fixed in 89e61d34d, at the lead's request. `atelier respond` takes
only an open fix-now finding, so the answer is here.

- **`import --verify` had the hole.** It passed a file whose row held an extra
  `"__proto__": {}`. It now compares the rows' own keys only. The new test in
  `card.test.ts` fails without the fix, and the guard added to `controls.ts`
  was caught in 3 of 3 runs.
- **The server's import did not.** It already looked at own keys only. New
  cases in `cards-file.test.ts` hold that for `__proto__`, `constructor`,
  `toString` and `hasOwnProperty`, in a row and in a link. They pass without
  any change to the server, so none of them fails on the earlier code.

Run one at a time with Bun 1.5.0: the typecheck exits 0, `card.test.ts` has 28
pass and `cards-file.test.ts` 15.
