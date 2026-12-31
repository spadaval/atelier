---
schema: atelier.item
schema_version: 3
id: atelier-vkxn
title: Print one repository's state as a compact snapshot with atelier snapshot
status: approved
mission: atelier-94jg
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ab99b72df-d954-44ed-b081-84ce72e604b1%3Adelegate-task%3A368abb3f-448b-4f5c-8c6d-c54628b00013
- thread:delegated-task:command%3Amcp%3A814c9c82-8523-4cd4-bf17-41653337250a%3Adelegate-task%3A1a45509d-6ae6-4e6f-9ac5-9c59e85e4301
- thread:delegated-task:command%3Amcp%3Aaf45b7f5-371b-4347-913b-a042e4e2462b%3Adelegate-task%3A28d048f9-00ba-4855-965e-d28574f205d2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:50:15.563Z
---

## Goal

`atelier snapshot` prints one repository's state as a small JSON document
that answers, without the repository: what is going on, what waits on a
person, and what is next. It reads as `status` reads, with the branches,
so a plan in review and an item in review are in it. `decisions.md`, 3, is
the list of what it holds and what it never holds.

It is the walking skeleton of the mission and is useful alone: anyone with
a checkout can run it.

## Ready for review

- [x] The **shape** test passes, and `ts/README.md` gives the schema with an example taken from this repository.
- [x] The **nothing-private** test passes: no path on a host, no tailnet name and no thread address survives from a title or a lead, a title that names a route such as `/api/history` is kept whole, and this repository's snapshot is under 20 KB.
- [x] `atelier snapshot --at <revision>` gives the base-only view for a caller with no branches, and the snapshot says which view it is.
- [x] The command changes no record and needs no network.

## Scope

In: the command, its projection in `@atelier/core`, its tests, the schema
in `ts/README.md`.

Out: sending (atelier-u50w), components, and the records under
`.atelier/work/`.

## Report

`atelier snapshot [--at REV]` prints one repository's state as JSON. The
projection is `ts/packages/core/src/snapshot.ts`, the scrub is `scrub.ts`
beside it, and `ts/README.md`, "The snapshot", has the schema with an example
from this repository.

**Size.** This repository's snapshot is 5,123 bytes with the branches and
5,104 with `--at master`. The bound does not depend on the number of records:
each list is capped (10 waiting on a person, 15 missions, 3 finished, 10 in
review, 5 startable), and so is every string, at 160 characters. The longest
title here has 150. With every list full of 250-character IDs and
four-byte characters, the test's snapshot is 48,256 bytes, under the
receiver's 64 KiB.

**Decisions.**

- `forge_url` is given only for a remote on github.com, and is built from the
  owner and the name, so a user name or token is never copied. A GitHub
  Enterprise host gets none: its name cannot be told from an SSH alias or a
  private machine. It does not need `forge` in `atelier.ts`: without one,
  the clone's forge remote, or `origin`, is read.
- `base_branch` and `slug` pass the same scrub and cap. A slug that was cut
  is no longer a slug, so the sender's own check refuses it.
- The scrub takes more than decisions.md, 3, lists: absolute paths under
  `/root`, `/tmp`, `/var`, `/mnt`, `/media`, `/srv`, `/opt`, `/Volumes` and
  `/private`; `$HOME/`; and the bare session IDs that older leads are. A
  checkout can be in the first, and the checklist says no path on a host. The
  cost is that a route starting `/media/` reads as a path. Home directories
  of the check's placeholder names, such as `user`, go too. Of the 521 titles
  here it changes one, which names two directories under `~/`.
- No network: `status` does not fetch, but in a partial clone Git itself
  fetches each object it lacks. `snapshot` turns that off, and fails.
- `last_commit_at` is the newest commit on the base or an unmerged branch
  read, so it can be later than the commit `revision` names.
- `finished_at` is when the record first read as finished, so a later edit of
  a closed mission does not make it the newest.
- The patterns of `public-files.test.ts` moved to `private-details.ts` beside
  it, so that both tests hold to one list. It imports nothing, since CI runs
  the first with nothing installed.
- The test that reads this repository's records is left out of the
  component's `watch`, as `public-files.test.ts` is: a change to records alone
  runs no CI job.

**What was run,** from `ts/`: `bun run typecheck`, clean; and `bun test` on
each file whole, one at a time, with no failure: `core/test/scrub` (6),
`cli/test/snapshot` (10), `cli/test/public-files` (3), `cli/test/dogfood` (7),
`cli/test/forms` (13), `cli/test/cli` (11), `cli/test/guidance` (6),
`core/test/reader` (39), `core/test/base` (30), `core/test/project` (43).
`ATELIER_TRUST_EXTENSIONS=1 bun packages/cli/src/entry.ts snapshot | wc -c`
printed 5123, and with `--at master` 5104.

Each guard was removed by hand to see `snapshot.test.ts` fail: the scrub, the
caps, both places that turn fetching off, `incomplete`, the shallow-clone rule
and the finish time. Five of these are now in `controls.ts`, of which only
`--texts` was run here (50 guards, each found once). `--no-merges` in the
branch log can go without a failure: Git lists no files for a merge by
default, and it is there to say so.

**Not tested:** the compiled executable, the whole `bun test` and the
controls, which are CI's; another repository than this one and the fixtures.

**Known limits.** `ts/README.md`, "The snapshot", names what the scrub does
not catch.

### Fix handoff after the approval

The mission's lead assigned a second thread this handoff, which took the item
over. An advisory second reader had found holes in the scrub, and the lead
ruled on each. The code is commit f98f5f8e2.

1. `scrub` goes on until a pass changes nothing. A thread address, a session
   ID and a tailnet IPv6 address may now follow a word directly, and a name or
   an IPv6 address ends where a drive letter or `file:` starts. The test joins
   every two and three of 18 forms with nothing between them.
2. A directory's name after a root or after `~` may start with any character,
   a digit after `~` too. Only a number, as in `~3/4`, is kept. A placeholder
   such as `<name>` under a home root now goes as well.
3. The zone of an IPv6 address goes whole, to the next space, bracket or
   quote, and the user in front of a bracketed address goes.
4. An unquoted path ends at the first space, and typographic quotes count as
   quotes. No title in this repository needed the continuation.
5. `finishes()` reads only finished missions' older texts. The partial-clone
   test covers it.
6. `ts/README.md`, `docs/product.md` and the header comments of `scrub.ts` and
   `snapshot.ts` separate what is absent by construction from the forms the
   scrub removes, and the README names what it does not catch.

Found beyond the list, inside the named forms, and fixed: a doubled slash
after a root; a user name that itself holds an `@`; a tailnet IPv4 address
after a dot that ends a word, or run together with another; and a server path
(`//server/share`) whose share starts with a character outside ASCII.

**The review's deferred findings.** Both are fixed in f98f5f8e2: 1-1pue.1 (the
user before a bracketed IPv6 address) and 1-1pue.2 (blobs of unfinished
missions). `atelier respond --fixed` takes only an open fix-now finding, and
refused both, so once the item is done they need `atelier drop`.

**Size and titles after the change.** This repository's snapshot is 5,123
bytes with the branches and 5,104 with `--at master`. Of the 488 item and
mission titles on this branch, the scrub changes one, the one it changed
before.

**What was run,** from `ts/`, one at a time: `bun run typecheck`, clean, and
`bun test` on each file whole, with no failure at the end: `core/test/scrub`
(8), `cli/test/snapshot` (10), `cli/test/public-files` (3),
`cli/test/dogfood` (7) and `cli/test/guidance` (6). `public-files` failed once,
on the text of the IPv6 pattern itself, which is now written so that it does
not match. `dogfood` and `guidance` ran before that last edit. With the old
`scrub.ts` and `snapshot.ts` in place, 4 of the 8 scrub tests and the
partial-clone test failed. The entries for `snapshot.ts` in `controls.ts` still
match its text once each, by a search; `controls.ts` was not run.

### For the second read

The lead ruled these out. Please do not reopen them without a new fact.

- **Paths under other roots** (`/data`, `/etc`, `/workspace`, a dot-directory
  at the root) **and a path glued to a compiler flag:** text alone does not
  tell them from a route or an option, and `decisions.md`, 3, chose to keep
  routes whole.
- **Percent-encoded, backslash-escaped, `\u`-escaped and double-encoded
  spellings, a full-width dot in a host name, and an IPv4-mapped IPv6 form of a
  tailnet address:** nobody writes a title that way by accident, and chasing
  encodings has no end.
- **A bare or custom host name:** syntax cannot find it. The README says so.
- **Escaped quotes inside a quoted path:** ruled out with no separate reason
  given.
- **What the command prints to standard error when it fails:** it stays on the
  host that ran the command and is never part of a snapshot. The sender
  (atelier-u50w) must keep it that way: it sends the document alone, never the
  command's error text.
- **The extra roots** (`/tmp`, `/var`, `/root`, `/mnt`, `/media`, `/srv`,
  `/opt`, `/Volumes`, `/private`) **stay.** They cost a route such as
  `/media/history`, and the second reader measured no ordinary title here
  changed by them.

### Second fix handoff after the approval

The mission's lead assigned a third thread this last handoff, which took the
item over. The second reader had read the fix above again, and the lead ruled
on what it found. The code is commit 714a69523.

1. A name after `~` starts with a letter of any script or `_`, or is empty.
   `~10ms/request` and `~-3/4` are kept again, and `~9name/x` is now kept too.
   This replaces the `~` half of point 2 above, and its special case for a
   plain number is gone. The path pattern takes the `u` flag for it.
2. A test covers `//server/share` where the share starts outside ASCII.
3. The comment on the loop in `scrub` no longer claims a proof that it ends,
   which `file:.` disproved. It says what the loop is for and what the tests
   run it on.
4. `ts/README.md` names the quotation marks the scrub knows, and as not
   caught: a path inside any other mark, a first directory that starts with a
   space, a name after `~` that starts with anything but a letter or `_`, and
   a tailnet IPv4 address after a digit and a dot. Checking its sentences
   against the code added two: a quoted path ends at the next mark of its
   kind, so at an apostrophe too, and a server's name in `//server/share` is
   ASCII only.

**What was run,** from `ts/`, one at a time, after the last edit to the code:
`bun run typecheck`, clean, and `bun test` on each file whole, with no failure:
`core/test/scrub` (8), `cli/test/snapshot` (10), `cli/test/public-files` (3),
`cli/test/guidance` (6) and `cli/test/dogfood` (7). `core/test/scrub` failed
with the share fix removed, with the old `~` rule, and with a name after `~`
held to ASCII letters. The snapshot is still 5,123 bytes with the branches and
5,104 with `--at master`. Of the 488 item and mission titles, the scrub
changes one, atelier-gl2y, as before. `controls.ts` was not run, and none of
its entries names a line changed here.

**What the second read found and the lead ruled out:**

- **A tailnet IPv4 address directly after a word that ends in a digit and a
  dot,** such as `node7.`: kept, because the same guard keeps version numbers
  whole. The README names it.
- **Quotation marks beyond the ones listed,** such as single guillemets and
  corner brackets: there is no end to the list. The README names it.
- **A space directly after the root inside a quoted path:** ruled out with no
  separate reason given. The README names it.
- **The opening quote lost when the user before a bracketed tailnet IPv6
  address is removed:** cosmetic.
- **`finished_at` of a mission finished on its own unmerged branch while the
  base still has it open:** the snapshot gives the base's older time until the
  branch merges, which is minutes, and the next snapshot corrects it.
- **The optional simplification of the IPv6 prefix pattern:** not taken. The
  pattern is written so that `public-files.test.ts` does not match its text.
