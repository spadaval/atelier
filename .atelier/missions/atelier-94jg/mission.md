---
schema: atelier.mission
schema_version: 3
id: atelier-94jg
title: Publish each repository's state as a snapshot that a reader on another machine can show
status: open
labels: []
lead: thread:delegated-task:command%3Amcp%3A2c672bf0-24e7-43ba-88c2-3d0f7aff5624%3Adelegate-task%3Adf91a32c-4686-421d-a8bc-e90a21624e5e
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
  send that fails changes nothing else and is tried again at the next
  fetch, and a change that arrives during a send is sent after it.
- No repository carries the receiver's address or a credential.
- The notes vault's server keeps the latest snapshot of each repository
  outside the notes, gives it to an agent in bash and to the viewer, and
  its own documents and threat model say so.

## Success criteria

- **shape:** a test builds a repository with a proposed mission on a
  branch, an open mission with items in each status, a `needs-human` item
  and an item in review, and finds each in the snapshot where
  `decisions.md`, 3, puts it. The proposed mission is among the missions
  and not among what waits on a person. A record that does not read sets
  `incomplete`. The schema is in `ts/README.md` with an example.
- **nothing-private:** a test builds records whose titles hold a home
  directory path and a tailnet name and whose lead is a thread address,
  and finds none of them in the snapshot; the snapshot of this repository
  passes the patterns of `ts/packages/cli/test/public-files.test.ts`; and
  its size is under 20 KB.
- **careful-send:** tests run the sender against a local receiver that
  redirects to a second listener, and find that neither the credential nor
  the body reaches the second; that a sign-in page is not counted as
  delivered; that an acknowledgement for another slug or revision is a
  failure; that a plain `http` destination that is not loopback is
  refused; and that a proxy named in the environment sees nothing.
- **on-change:** tests against a stand-in receiver show each of these with
  no further change to the repository: a moved ref starts the sender once;
  a send that fails is tried again at the next fetch and then succeeds; a
  repository never sent is sent when the server starts; and, with the
  first request held open, a branch moved again without the base moving is
  sent after the first finishes, with no two senders at once, checked by
  the branch-derived content since both snapshots carry one revision.
- **received:** recorded by the programme's lead in atelier-fhxb: the
  vault's server stores a snapshot, refuses one whose slug does not match
  its address or that is over the cap while keeping the one before, and
  serves it in bash and to the viewer.
- **live:** checked by the lead after atelier-u50w has merged and the
  build is installed on the first host, and written in this mission's
  Result, not in an item's Report before review. The Result quotes the
  receiver's copy for this repository, which is public, with a revision
  that is its base tip at that time, and shows an item sent to review here
  appearing in that copy with no command run for it. For the five other
  repositories it says only that each one's copy matched its base tip.
  Their titles are not quoted here; some of them are private.

What will still not be true or proven when this closes:

- The viewer does not show snapshots. That is the viewer's own work.
- Snapshots stop while the host is offline. Each then shows its last
  state and its time.
- CI publishes nothing, and no token is limited to the snapshot route
  (`decisions.md`, 1).
- A snapshot says nothing of components or their documents. That is an
  item to file once this mission and `atelier-a7yt` have both merged, since
  it needs the report that mission builds and an item cannot be blocked by
  one that is not yet on the base.
- Nobody has measured whether a returning reader finds what they need in
  one. The cold-start usability check can say, once the viewer shows them.

## Scope

- atelier-vkxn: `atelier snapshot` prints the snapshot. It can start now
  and needs nothing else.
- atelier-fhxb: the vault's server accepts and serves a snapshot. The work
  is in a private repository under its own rules, done by agents there;
  this item records that it is live, and holds atelier-u50w back until
  then. The programme's lead closes it.
- atelier-u50w: `atelier snapshot --send`, and `atelier-server` starting
  it when a repository's state differs from the last one sent.

Out of scope: anything in the viewer; sending from CI; a token limited to
one route; components and their documents' health; the records under
`.atelier/work/`; live thread state; history beyond the last three
finished missions.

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

## Plan responses

- 1-lb60.1: fixed in 2bc4d46769b47b419fa241afdd741415cc94bb05
- 1-lb60.2: fixed in 2bc4d46769b47b419fa241afdd741415cc94bb05
- 1-lb60.3: fixed in 2bc4d46769b47b419fa241afdd741415cc94bb05
- 1-89i5.1: fixed in 2bc4d46769b47b419fa241afdd741415cc94bb05
- 1-89i5.2: fixed in 2bc4d46769b47b419fa241afdd741415cc94bb05
- 1-89i5.3: fixed in 2bc4d46769b47b419fa241afdd741415cc94bb05
- 1-89i5.4: fixed in 2bc4d46769b47b419fa241afdd741415cc94bb05
- 1-89i5.5: fixed in 2bc4d46769b47b419fa241afdd741415cc94bb05
