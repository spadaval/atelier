---
schema: atelier.item
schema_version: 3
id: atelier-zhj8
title: Remove the private-notes and library routes, their readers in core, and their configuration
status: done
mission: atelier-w6hj
labels: []
priority: high
blocked_by:
- atelier-v01w
- atelier-ey7h
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:43.091Z
---

## Goal

Remove the two routes that read files outside the tracker's records, `POST
/api/private-notes` and `POST /api/library`, and the code that existed only
for them: the server's two transports, the readers in `@atelier/core`, their
examples, their configuration keys and their document. T3 Code's own file
search does this job for the frontend now.

What this owes the Outcome: no route, reader, key or document of private
notes or the library remains, and nothing else in core or the examples
breaks. `architecture.md` in atelier-w6hj's directory has the list and the
assumption to check first: that nothing else calls the readers.

## Ready for review

The lead may sharpen these once atelier-ey7h has landed.

- [ ] `POST /api/private-notes` and `POST /api/library` answer 404 with the
  unknown route's body, after the Host check like any other path. Tests
  hold both, on a loopback listener.
- [ ] The server's `private-notes.ts` and `library.ts`, their tests, and
  their types under `src/api/` are gone.
- [ ] `@atelier/core` no longer holds or exports `ProjectLibrary`,
  `PrivateNotesReader`, `PrivateRoot`, `pinPrivateFile` or what only they
  used. The Report gives the search that showed each had no other caller,
  and names anything kept or moved because something else calls it
  (`markdownCitations` is one to decide).
- [ ] `ts/examples/library/` and `ts/examples/private-notes/` are gone, and
  the examples that remain run: `bun examples/run.ts` and
  `ts/examples/examples.test.ts` pass.
- [ ] A configuration that holds `private_notes_file`, `library_sources` or
  `library_origins` is refused by name, as the earlier removed keys are. A
  file that names no repository, root or program source is refused as
  before.
- [ ] `docs/architecture/private-notes.md` is deleted, with the sections of
  `ts/README.md`, `docs/design.md`, `docs/product.md` and
  `docs/architecture/desk.md` that describe the two routes and readers as
  present. `docs/design.md` says they were removed and why. No link is
  broken.
- [ ] atelier-kt87's test passes with no assertion changed, and the tests
  of `/api/programs` pass unchanged.
- [ ] `CHANGELOG.md` says what went and which keys a host must delete.

## Scope

In: `ts/packages/server` (the two routes and keys), `ts/packages/core` (the
readers and their tests), `ts/examples/`, and the documents named.

Not in: `project-links.ts`, `project-source.ts` and `atelier open`, which
stay; `/api/programs`; deleting any file on a host, which is atelier-lb8m's.

Delivered on atelier-z5cd's branch, in commits of its own, and reviewed there
with it (atelier-w6hj's `decisions.md`, "Pace, 30 December 2026"). It has no
branch, and the lead closes it with that merge as its result.

## Report

Delivered on atelier-z5cd's branch in commits of its own and reviewed there with it, one round, approved with no findings. Merged to master at 519995437197 (pull request 522). atelier-z5cd's Report answers each Ready for review line of this item under a heading of its own.
