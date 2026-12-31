# Decisions: repository snapshots

Decided by the planner on 31 December 2026, after two contributors from
other labs read the code and the receiver's documents. The forks the
owner's taste would settle are marked **Put to the owner**.

## What exists

- `atelier status --json` and `atelier-server`'s API give one repository's
  work to a program on the same host. Nothing gives it to a reader on
  another machine.
- The owner's notes vault is served by a small server kept in a private
  repository of its own. Its bash has computed files under `/live/`, and
  its viewer lists the vault's program records. It accepts nothing
  published from outside. Every token it knows opens the whole vault.
- Of the six tracked repositories on the first host, two have CI. Four
  have none and no forge configured.
- That host is sometimes offline for days. The vault's server is not.

## 1. The host sends it, with the token it already holds. **Put to the owner**

`atelier snapshot --send` posts one repository's snapshot to a receiver
named in a file on the host, outside every repository. The host's agents
already hold a token for the vault, and the sender uses it.

- CI cannot do this for four of six repositories, and a token in CI's
  secrets, one of them in another organisation, would open the whole vault.
- Committing snapshots to the vault would add a commit to the notes'
  history for every change in any repository.
- The receiver fetching them would need each repository to commit a file
  that every merge changes, or the receiver to understand six
  repositories' records.

The cost of this choice: snapshots stop while the host is offline, and each
then shows the last state it was sent, with its time. And the sender holds
more authority than writing a summary needs. The architecture contributor
would give it a token limited to the one route. On this host that changes
little, since the same user can already read the wider token's file, and
it becomes necessary the day CI sends snapshots.

The fork for the owner: reuse the agents' token now, or first create a
token the receiver limits to the snapshot route, which also lets the two
repositories with CI publish while the host is away. The mission proceeds
on reuse. Moving to a limited token later changes one line of a host file.

The sender is careful whatever the token: it sends the credential only to
the destination in the host's file, follows no redirect, since a failed
request to the receiver can redirect to a sign-in page, and counts a send
as delivered only on an acknowledgement that names the slug and revision it
sent. It refuses a destination that is plain `http` unless it is loopback,
and it does not send through a proxy named in the environment, which is
why `ts/packages/cli/src/card.ts` already avoids `fetch` for a token.

### The contract between sender and receiver

The two sides are in repositories that cannot read each other, so this is
the whole of it:

- **Request:** `PUT <base>/<slug>`, where `<base>` is the address in the
  host's file and `<slug>` is the repository's slug, which the sender
  checks is a slug before it joins them. The body is the snapshot, as
  `application/json`, at most 64 KiB.
- **Credential:** the header names and values the host's file gives. The
  sender adds none of its own and sends them to that origin only.
- **Accepted:** status 200 with a JSON body `{"slug", "revision",
  "received_at"}`, where the first two equal what was sent.
- **Refused:** any other status, any redirect, a body that is not that
  JSON, or a slug or revision that differs. A refusal leaves the
  receiver's previous snapshot in place.
- **Read:** the receiver's own business, described in its repository.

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
(`notify.command`). It keeps, for each repository, the state of its refs at
the last send that succeeded, taken before the sender started and recorded
only when the sender exits zero. At each fetch, when a repository's refs
differ from that and no sender is running for it, it starts `atelier
snapshot --send` for that repository as a child process. The server makes
no request itself and holds no token.

Both reviewers of this plan found that "repaired at the next change" lost
updates: a change that arrives while a send is running, a send that fails
while the host or the receiver is away, and a quiet repository when the
server first starts. Comparing with the last successful send covers all
three with no new timer and no queue: a failed send is tried again at the
next fetch, and a change during a send is sent after it.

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
- What waits on a person: open `needs-human` items, and nothing else. A
  plan in review waits on agents, since nothing here waits for a person's
  approval, so it is not listed here.
- Missions: ID, title, whether it is proposed, open or in progress,
  whether it has a lead, its items counted by status, its last activity. A
  proposed mission is a plan on a branch, shown so that the owner can see
  it and stop it.
- The newest three finished or dropped missions.
- Items in review with their round, the first five startable items, and
  counts of open items in no mission, blocked items and unsettled deferred
  findings.
- `incomplete`, true when a record on the base or a branch did not read
  and so is missing from the lists, as `atelier-server` already says of
  its own answers.
- Later, in an item filed once both missions have merged: each component's
  name, lifecycle, `userFacing` and document health as counts.

Kept out by construction: record bodies, Reports, review text, skip
reasons, thread addresses and titles (`has_lead` in place of the lead),
checkout paths, and full history. Every string passes one scrub in
`@atelier/core` that removes what `ts/packages/cli/test/public-files.test.ts`
refuses (home directory paths, tailnet names and addresses), other local
path forms (`~/`, `file:`, drive and UNC paths) and thread addresses. It
replaces the match, not the whole string, and leaves an ordinary route
such as `/api/history` alone: the scrub in `programs.ts` would blank two
open items' titles here, and misses tailnet names. A snapshot of this
repository stays under 20 KB by capping its lists and giving totals, and
the sender refuses one over the contract's 64 KiB.

Declined for now: the records under `.atelier/work/`. The only repository
that has them is the vault, whose viewer reads them from its own files.

`docs/design.md` records that output is Markdown for every reader, with no
JSON mode for agents. This is JSON for a program on another machine, as
`status --json` is for a harness extension.

## 4. The receiver keeps snapshots outside the vault's files

In its own storage, never as a note: not indexed, not searched, not pushed
to the vault's repository, and served as data. It accepts and answers as
the contract in section 1 says. Bash reads
`/live/atelier/<slug>.json`, and the viewer has one read that lists them
all. The receiver's own repository documents the route and adds it to its
threat model, in the same change.

A change to this storage does not move the signal the viewer listens to
for file changes, so the viewer asks again when it is opened or focused.
That is the viewer's work, in another track.
