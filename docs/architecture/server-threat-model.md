# Threat model: atelier-server

`atelier-server` ([what it is and how it runs](server.md)) protects three
things:

- **What it serves for reading:** the records and Markdown of every repository
  in its configuration, and the title, status and latest line of any thread
  T3 Code knows. A repository or a thread may be private.
- **The follow-up cards:** the one data it stores that exists nowhere else,
  and the only thing a request can change.
- **The host's own account.** It runs as the owner's user, and runs each
  served repository's `atelier.ts` with that user's rights.

It protects them from other machines, from a web page open in a browser on
the host, and, for the cards alone, from other programs on the host that do
not hold the token. It serves one person. The processes and people that
person already trusts with the account are not adversaries here.

## What stands in the way

- **Nothing off the host can connect.** `listen` takes `127.0.0.1:<port>` and
  `[::1]:<port>`; any other address stops the start (`socket` in
  `config.ts`). A frontend on another machine comes through T3 Code's tunnel,
  which signs people in and arrives from loopback.
- **A page cannot reach it by a name of its own.** A request whose `Host` is
  not in `hosts` is refused with 403 before its path is looked at, which stops
  a page whose domain is made to resolve to loopback.
- **A page cannot read an answer** unless its exact origin is in
  `read_origins`, which is empty by default and takes no wildcard and no
  `null`. Even then it reads only the routes and query forms
  `integrationRead` in `server.ts` lists. The document, program and card
  routes are not among them.
- **A request changes no record.** Every route but the cards' answers only
  `GET` and `HEAD`. It runs `git fetch` on a timer, where `fetch_seconds` is
  not zero, and never because it was asked something. In a partial clone Git
  itself may still fetch an object a read needs and the clone lacks.
- **The cards ask for a token.** Every card route needs the bearer token,
  which it reads from the `Authorization` header alone, compares by digest in
  constant time, and checks before it reads the body or looks for the route.
  The server makes the token at random in a file of mode `0600` and refuses to
  use a file that others can read or write. No card answer grants another
  origin or answers a preflight, so a page cannot send the header.
- **The card database is the owner's to read.** The data directory and its
  backups are `0700`, and the database's files and each finished backup
  `0600`, set again at every start. Any other file left there keeps its mode.
- **No value from a request becomes a command or a path.** A repository is
  looked up by name among those served, an ID and a commit must match a
  pattern, a pull request is a number, and a document is a `.md` path that
  stays in the repository and is read from a commit, never from disk.
  Programs are started from argument lists, with no shell.
- **Repository code runs only where the owner said so, and only the base's.**
  `atelier.ts` is run only in a clone where the owner ran `atelier trust`, or
  with `ATELIER_TRUST_EXTENSIONS=1` in the server's own environment. It is the
  base's copy and never a branch's, in a child process that is ended after ten
  seconds. Taking the trust back stops the answers at the next request. The
  built server ignores a `.env` or `bunfig.toml` in a clone, so a clone cannot
  trust itself. `/api/programs` runs none of it.
- **Neither token is in an answer or a log line,** the cards' or T3 Code's.
  T3 Code's is asked for with the scope that reads threads, lasts an hour, is
  held in memory, and a stop tries to revoke it without checking that it
  was. The server has no credential for a
  snapshot's receiver: the command it starts reads that itself.

## Decisions

- **Loopback instead of a sign-in** (2026-12-30, atelier-wyy7). It once
  listened on an address other machines reached, with no sign-in, so whoever
  reached that read everything. T3 Code's tunnel already signs people in, so
  the address went and no second sign-in was built.
- **A token for the cards, on loopback too** (2026-12-26, atelier-tho0). They
  can be written, and the tunnel arrives as any local connection does, so
  loopback says nothing about who asks.
- **No route writes a record or starts an agent** (2026-12-30, atelier-ey7h).
  Those that did had no sign-in and lost their only client. One that comes
  back needs an answer to who may call it.
- **An unusable token file or database costs only the cards** (2026-12-26,
  atelier-tho0). They answer 503 and every other route goes on: the server
  neither replaces the file nor serves the cards without it.
- **It starts the command that sends snapshots, and sends none itself**
  (2026-12-31, atelier-u50w), so the receiver's credential never enters a
  process that answers requests.

The [design record](../design.md#decisions) holds each in full, with what was
[tried and removed](../design.md#tried-and-removed).

## Not defended

A review finding that asks to harden one of these is out of scope, unless it
shows that the reason given is wrong.

- **Any local program, of any user of the host, can read everything but the
  cards.** The host is taken to be one person's. That includes a thread's
  latest line and the summaries of `program_repos`.
- **A program running as the owner** can read the token file and the database,
  and can change the configuration, whose `gh`, `[t3]`, `[notify]` and
  `[snapshots]` commands the server runs. It needs no way in.
- **Whoever T3 Code's tunnel lets in** is a local program to this server. It
  cannot tell them apart, and their sign-in is T3 Code's to defend.
- **Whoever can push to a trusted repository's base branch** runs code here.
  The server fetches on its timer and reads the base at the remote's copy unless
  the local branch is ahead, so a pushed `atelier.ts` runs, as the owner, with
  nobody pulling it. The child process gives it a time limit and confines
  nothing.
- **An origin in `read_origins`** is trusted with what those routes hold, and
  so is every page it loads.
- **Any commit in a served clone can be read,** not only the base's: the
  document route gives a `.md` file at any full commit ID the clone holds,
  one on an unmerged branch or since deleted included.
- **Errors are not cleaned.** A failure can quote Git's message and a
  directory of the host. Only `/api/programs` and the cards withhold them.
- **A local program can wear it out,** and so can a page, with requests whose
  answers it cannot read. There is no rate limit, and answers are kept in
  memory with no bound on how many. The unit caps the server at 1 GiB and one
  core, and restarts it after a crash.
- **The database is not encrypted,** and its backups are on the same disk.
