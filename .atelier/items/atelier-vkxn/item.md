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

**Known limits.** A bare host name is not found. An unquoted path with several
spaces in one name leaves its end behind (`~/My Old Notes/x` leaves
`Old Notes/x`).
