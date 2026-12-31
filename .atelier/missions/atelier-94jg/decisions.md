# Decisions: repository snapshots

Status: Explore. Each fork lists the options the planner found and the one
it leans to. Contributors add options, costs and risks under
"Contributions". The planner then collapses each to one decision.

## What exists

- `atelier status --json` and `atelier-server`'s API give one repository's
  work to a program on the same host. Nothing gives it to a reader on
  another machine.
- The owner's notes vault is served from a Cloudflare Worker in a private
  repository of its own. That Worker's bash has computed files under
  `/live/`, and its viewer already lists the vault's program records. It
  accepts nothing published from outside, and its GitHub token reads one
  repository, the vault's.
- Of the six tracked repositories on the planner's host, two have CI
  (this one, and one in another organisation). Four have none, and no
  forge configured. Their merges are made by `atelier merge` on a host.
- That host goes offline for a move in early January 2027. The Worker and
  GitHub stay up.

## Fork 1: how a snapshot reaches the reader

- **A. The host that merges sends it.** `atelier snapshot` prints one
  repository's JSON. A publisher on the host sends it to the Worker with a
  token the host already holds for its agents. No new credential, and it
  covers the four repositories with no CI.
- **B. CI sends it.** Covers two repositories of six, and needs a token in
  CI's secrets. Every token the Worker has today opens the whole vault, so a
  token for CI first needs the Worker to limit one token to one route.
- **C. The snapshot is committed to the vault.** Every merge in any
  repository becomes a commit in the notes' history, and whatever commits it
  can write notes.
- **D. The Worker fetches it.** The snapshot would have to be a committed
  file in each repository, changed by every merge, or the Worker would have
  to read and understand six repositories' records.

Planner leans to A now, and B later for the repositories with CI once a
route-limited token exists.

### Contributions

## Fork 2: what sends it, on the host

- **A. `atelier merge`, after the merge lands**, when a file on the host,
  outside every repository, says where to publish. Best effort: it prints
  what happened and never fails a merge.
- **B. `atelier-server`**, which already reads every repository on the host
  and already talks to the forge. It sends when a base's tip changes. It
  covers merges made by any means, but gives a server that today changes
  nothing a first outgoing write.
- **C. Whoever remembers to run it.** The design record's `land` shows how
  that goes.

The repository itself carries no address and no token: where to publish is
the reader's business, kept on the host, as `atelier open`'s bindings are.

Planner leans to A.

### Contributions

## Fork 3: what a snapshot holds

It must be small, safe to show, and enough to answer "what is going on in
this repository, and what is next" without the repository.

Planner's starting point: schema version, slug, base branch, revision,
generated time; each open mission with its title, lead and its items counted
by status; items that wait on a person; items in review; the count of open
items in no mission; and, once mission `atelier-a7yt` lands, each component
with its lifecycle, `userFacing`, and its documents' health. Titles only: no
record bodies, no paths outside the repository, no thread addresses.

Open: whether records of other kinds (`.atelier/work/`) appear, and how a
reader turns an item's ID into a link.

### Contributions

## Fork 4: where the Worker keeps it

- **A. In its own table, outside the vault's files.** It is not a note, it
  is not pushed to the vault's GitHub repository, and it is served as data.
- **B. As a file in the vault.** See Fork 1, option C.

Planner leans to A.

### Contributions
