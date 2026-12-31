# Decisions: repository snapshots

Decided by the planner on 31 December 2026, after two contributors from
other labs read the code and the receiver's documents. The forks the
owner's taste would settle are marked **Put to the owner**.

## What exists

- `atelier status --json` and `atelier-server`'s API give one repository's
  work to a program on the same host. Nothing gives it to a reader on
  another machine.
- The owner's notes vault is served by a Cloudflare Worker in a private
  repository of its own. Its bash has computed files under `/live/`, and
  its viewer lists the vault's program records. It accepts nothing
  published from outside. Every token it knows opens the whole vault.
- Of the six tracked repositories on the first host, two have CI. Four
  have none and no forge configured.
- That host goes offline for a move in early January 2027. The Worker
  stays up.

## 1. The host sends it, with the token it already holds. **Put to the owner**

`atelier snapshot --send` posts one repository's snapshot to a receiver
named in a file on the host, outside every repository. The host's agents
already hold a token for the vault, and the sender uses it.

- CI cannot do this for four of six repositories, and a token in CI's
  secrets, one of them in another organisation, would open the whole vault.
- Committing snapshots to the vault would add a commit to the notes'
  history for every change in any repository.
- The Worker fetching them would need each repository to commit a file
  that every merge changes, or the Worker to understand six repositories'
  records.

The cost of this choice: snapshots stop while the host is offline, and each
then shows the last state it was sent, with its time. And the sender holds
more authority than writing a summary needs. The architecture contributor
would give it a token limited to the one route. On this host that changes
little, since the same user can already read the wider token's file, and
it becomes necessary the day CI sends snapshots.

The fork for the owner: reuse the agents' token now, or first create a
token the Worker limits to the snapshot route, which also lets the two
repositories with CI publish while the host is away. The mission proceeds
on reuse. Moving to a limited token later changes one line of a host file.

The sender is careful whatever the token: it sends the credential only to
the exact destination in the host's file, follows no redirect, since a
failed request to the receiver can redirect to a sign-in page, and counts a
send as delivered only on an acknowledgement that names the slug and
revision it sent.

## 2. `atelier-server` starts the sender when a repository's state changes

The contributors disagreed, and both had a point.

- The architecture contributor showed that sending after `atelier merge`
  misses most of what a reader wants. Work in review, started items and
  proposed plans live on branches, not on the base: at `34d408d2b`,
  `atelier status --json` showed two proposed missions that `status --at
  master` did not. A sender that fires on a merge reports them late or
  never, and a CI checkout cannot see them at all.
- The product contributor wanted the server left alone: missions
  `atelier-5t88` and `atelier-w6hj` had just reduced it to a reader on
  loopback, and a sender inside it would be its first outgoing write.

Decision: the server already fetches every repository it serves on a timer
(`keepFetching`) and already starts a host command on news
(`notify.command`). When a repository's refs change it starts `atelier
snapshot --send` for that repository, as a child process. The server makes
no request itself and holds no token. It needs no new timer, covers a
change made by any means, and repairs a missed send at the next change.

Declined: sending from `atelier merge` (above); a separate timer, which is
one more thing to install and forget; and whoever remembers, which is how
`land` failed.

One sender per repository, so the receiver keeps the last snapshot it was
sent. The contributor's versioned replace, which orders two senders, waits
until there are two.

## 3. What a snapshot holds

Enough to answer, without the repository: what is going on, what waits on
a person, and what is next. Read as `status` reads, with the branches.

- `schema_version`, `slug`, `base_branch`, `revision`, `generated_at`, and
  `last_commit_at`, so a quiet repository does not look current.
- `forge_url` when the repository has a public or private forge page, so a
  reader can link an ID. None per item.
- What waits on a person: open `needs-human` items and proposed missions.
- Open missions: ID, title, whether it is proposed, open or in progress,
  whether it has a lead, its items counted by status, its last activity.
- The newest three finished or dropped missions.
- Items in review with their round, the first five startable items, and
  counts of open items in no mission, blocked items and unsettled deferred
  findings.
- Later, with atelier-19yo: each component's name, lifecycle, `userFacing`
  and document health as counts.

Kept out by construction: record bodies, Reports, review text, skip
reasons, thread addresses and titles (`has_lead` in place of the lead),
checkout paths, and full history. Every string passes the scrub
`ts/packages/server/src/programs.ts` already applies to paths. A snapshot
stays under about 20 KB by capping its lists and giving totals.

Declined for now: the records under `.atelier/work/`. The only repository
that has them is the vault, whose viewer reads them from its own files.

`docs/design.md` records that output is Markdown for every reader, with no
JSON mode for agents. This is JSON for a program on another machine, as
`status --json` is for a harness extension.

## 4. The receiver keeps snapshots outside the vault's files

In its own storage, never as a note: not indexed, not searched, not pushed
to the vault's repository, and served as data. It accepts a body under a
size cap whose `slug` matches the address it was sent to, and a malformed
or oversized one leaves the previous snapshot in place. It answers with the
slug, the revision and the time it received them. Bash reads
`/live/atelier/<slug>.json`, and the viewer has one read that lists them
all. The receiver's own repository documents the route and adds it to its
threat model, in the same change.

A change to this storage does not move the signal the viewer listens to
for file changes, so the viewer asks again when it is opened or focused.
That is the viewer's work, in another track.
