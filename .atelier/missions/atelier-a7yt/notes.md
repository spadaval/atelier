# Notes: one atelier.ts

The lead's notes. `architecture.md` holds what was built and `decisions.md`
what was decided; this holds what the lead ruled and what the cutover needs
named.

## The prepared changes of the cutover

atelier-mob2's Ready for review list asked its Report to name, for each of
the six other repositories, the prepared and reviewed change. The lead
reshaped that line on the item's branch on 31 December 2026: those changes
are made with the item's converter, so they could not exist before it did,
and the item's Report is fixed before they are reviewed. The line now asks
the Report to say how each is made and checked, and this file to name each
before the sitting. The sitting's first check reads the list below.

Each change adds `atelier.ts` and deletes `.atelier/config.toml`. Each was
reviewed under its own repository's rules by a thread that did not write
it, the new build's `atelier check --at` passes on it, and its policy was
compared with the old file's field by field, by its implementer and again
by its reviewer. None is merged: each merges in the sitting.

- `astromech`: `astromech-t7bl`, approved in review 1-n1kj
- `buildbook`: `buildbook-8l7v`, approved in review 1-vmwb
- `cosplay-studio`: `cosplay-studio-y58q`, approved in review 1-53ea
- `worldcrafter`: `worldcrafter-cys8`, approved in review 1-c2zi
- `lor`: `lor-kswh`, approved in review 1-i7z7
- notes vault: a plain commit by the programme's lead; no item

## Rulings

- **The host criterion's "the server lists each"** (31 December 2026): read
  as "the server lists every repository it listed before the sitting, and
  still reads the notes vault as a programme source". The server on the
  first host serves five of the seven; `buildbook` and the notes vault are
  converted and were never served. A conversion does not change which
  repositories the owner sees there.
- **`merge` refuses a branch whose `atelier.ts` names another base or forge
  remote than Git does** (atelier-sff0, rule `renames base`): two reviewers
  disagreed and the lead ruled it in. `architecture.md`, "What atelier-sff0
  built", has the reason.
- **Nothing under `.atelier/` is policy code** (atelier-uckh): the lead's
  fix for a backlog branch weakening a check through an imported file.
  `architecture.md`, "What atelier-uckh built".
- **The converter refuses any existing `atelier.ts`** (atelier-mob2): no
  repository on the first host has the one shape it had been written to
  rewrite, so that code went, and the notes vault's file is written by hand.
