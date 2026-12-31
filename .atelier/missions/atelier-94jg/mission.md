---
schema: atelier.mission
schema_version: 3
id: atelier-94jg
title: Publish each repository's state as a snapshot that a reader on another machine can show
status: open
labels: []
lead: null
planners:
- thread:delegated-task:command%3Amcp%3Ab355c215-d54a-4924-9812-7b87e86f30fc%3Adelegate-task%3A04274017-b350-4d78-b36d-da2f716da6c0
ready: null
created_at: 2026-12-31T07:42:27.800Z
---

## Why

Sumeet gave this direction on 30 December 2026, in the charter of a
programme he keeps in his private notes. That charter is not in this
repository; what it asks of this one is restated here.

His aim for that programme, in his words, is that the plan should not
"live in my head": he wants "to be able to see what's going on, see where
we were, see what's next", and "an agent to be able to do that as well".
For this repository he asked that `atelier` publish compact JSON
summaries, one per repository, with the revision and the time, so that the
viewer of his notes vault can show missions and document health across
repositories without running any repository's code.

What the planner inferred, and he did not say: that the summary must be
read with the branches, as `status` reads, or it misses everything in
review; that it is sent from his host and not from CI, since four of his
six tracked repositories have no CI; and what the summary holds
(`decisions.md`, 3).

## Outcome

- `atelier snapshot` prints one repository's state as a small JSON
  document: what waits on a person, each open mission and where it stands,
  what is in review, what can start next, what finished last, and when the
  repository last changed. It is useful to anyone with a checkout, with no
  receiver at all.
- A snapshot holds titles, IDs, counts and times. It holds no record body,
  no review text, no thread address and no path on a host.
- On the first host, when a repository's state changes, its snapshot
  reaches the receiver named in a file on that host within one fetch
  interval of `atelier-server`, with no step by a person or an agent. A
  send that fails changes nothing else and is repaired at the next change.
- No repository carries the receiver's address or a credential.
- The notes vault's server keeps the latest snapshot of each repository
  outside the notes, gives it to an agent in bash and to the viewer, and
  its own documents and threat model say so.
- Once components can declare documents (`atelier-a7yt`), a snapshot
  carries each component and its documents' health.

## Success criteria

- **shape:** a test builds a repository with a proposed mission on a
  branch, an open mission with items in each status, a `needs-human` item
  and an item in review, and finds each in the snapshot where
  `decisions.md`, 3, puts it. The schema is in `ts/README.md` with an
  example.
- **nothing-private:** a test builds records whose titles hold a home
  directory path and a tailnet name and whose lead is a thread address,
  and finds none of them in the snapshot; the snapshot of this repository
  passes the patterns of `ts/packages/cli/test/public-files.test.ts`; and
  its size is under 20 KB.
- **careful-send:** tests run the sender against a local receiver that
  redirects to a second listener, and find that neither the credential nor
  the body reaches the second; that a sign-in page is not counted as
  delivered; and that an acknowledgement for another slug or revision is a
  failure.
- **on-change:** a test moves a served repository's ref and finds the
  server started the sender once for that repository, and that a receiver
  which is down costs nothing but that send.
- **received:** recorded by the programme's lead in atelier-fhxb: the
  vault's server stores a snapshot, refuses one whose slug does not match
  its address or that is over the cap while keeping the one before, and
  serves it in bash and to the viewer.
- **live:** on the first host, for each of the six tracked repositories,
  the item's Report quotes the receiver's copy with a revision that is the
  repository's base tip at that time; and after an item is sent to review
  in this repository, the receiver's copy shows it in review without any
  command being run for it.

What will still not be true or proven when this closes:

- The viewer does not show snapshots. That is the viewer's own work.
- Snapshots stop while the host is offline. Each then shows its last
  state and its time.
- CI publishes nothing, and no token is limited to the snapshot route
  (`decisions.md`, 1).
- Nobody has measured whether a returning reader finds what they need in
  one. The cold-start usability check can say, once the viewer shows them.

## Scope

- atelier-vkxn: `atelier snapshot` prints the snapshot. It can start now
  and needs nothing else.
- atelier-fhxb: the vault's server accepts and serves a snapshot. The work
  is in a private repository under its own rules; this item records that
  it is live, and holds atelier-u50w back until then.
- atelier-u50w: `atelier snapshot --send`, and `atelier-server` starting
  it when a repository's state changes, live for the six repositories.
- atelier-19yo: components and their documents' health in the snapshot,
  once `atelier-a7yt` has built the report they come from.

Out of scope: anything in the viewer; sending from CI; a token limited to
one route; the records under `.atelier/work/`; live thread state; history
beyond the last three finished missions.

## Authority

- **Waits for the owner: nothing.** The sender uses a token the host's
  agents already hold, for a receiver that is his own. A revert stops it.
- **Sent outside: a snapshot, to the owner's own vault and nowhere else.**
  The destination is whatever the host's file names. No implementer adds a
  second destination, and no test sends to a real receiver.
- **The receiver's repository keeps its own rules,** and its threat model
  changes in the same change as the route.
- **Private material stays out.** This repository is public. No record,
  test or document here names the receiver's address, a path under a home
  directory, or the contents of a private repository.
- **No new gate.** Nothing in `merge`, `check` or a hook waits on a
  snapshot.

## Result
