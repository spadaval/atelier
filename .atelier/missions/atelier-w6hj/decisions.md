# Decisions

Sumeet set the direction on 26 December 2026; the first section is his. The
rest are the planner's, made from the tree at `8262cb8ca` and from the T3
frontend's source. Each says what was turned down and why.

## The human's

- Retire the standalone web app in `desk/` completely, with `/embed`, its
  end-to-end and live checks and its CI job.
- Delete `POST /api/action`, `POST /api/sessions`, `act.ts`, `sessions.ts`
  and the links in `news.ts` that point into the web app. Stops and answers
  stay in T3 Code's threads and the `atelier` command.
- Drop `POST /api/private-notes` and `POST /api/library`, with
  `private-notes.json` and `library-projects.json`. T3 Code's own file
  search replaces them.
- Drop the unauthenticated tailnet listener, so the server binds loopback
  only.
- Keep `/api/programs`, every read route the T3 frontend uses, and the cards
  API.
- Delete only after the T3 frontend is verified live on `atelier-server`.
- No server state without a reader.

## One mission, behind one gate

Seven items after the gate, one at a time, in one mission.

A mission for each deletion was turned down: they share one outcome, the
same four files and the same host step, and each would cost two plan
reviews. Planning now and holding every item behind atelier-v01w was chosen
over planning after the frontend is live, so that the deletions can start
the hour it is, on a plan already reviewed. The cost is that the tree may
move before the gate opens; `architecture.md` is a living document, and the
lead brings its facts up to date when the gate closes.

## The gate is an item only the programme's lead closes

atelier-v01w is labelled `needs-human` and blocks every other item.

Atelier lets any thread close an open item, so the label and the item's own
words are what keep it shut: `status` lists it as waiting on a person and
advises no thread to take it. The fact it records happens in other
repositories, so no thread working here can know it. A date in the plan was
turned down because the second step has none, and a check the lead runs
itself was turned down because "the frontend is live" means the owner's
running T3 Code, which this mission may not touch.

## The web app goes before the routes it called

`desk/` is deleted first, then the routes.

The web app typechecks and builds against the server's response types, and
CI's `desk` job runs for a change to them. Removing a route's types first
would break that job, or force edits to an app about to be deleted.

## The frontend's requests are held by a test before anything is deleted

atelier-kt87 adds the test while every route still exists, and later items
may change its assertions only for the three fields below.

Relying on the existing contract tests was turned down: they check answers
against the response types, and several are about routes this mission
removes, so they will be edited by the same items they would have to judge.
A separate file that lists exactly what the frontend sends is the one thing
a reviewer of each deletion needs to see untouched.

## Three fields leave the answers

`can_stop` leaves a mission's page, `can_answer` leaves an item's page, and
`link` leaves each piece of news in `/api/inbox`.

Each describes something only the web app did. `can_stop` and `can_answer`
say whether the server could publish a stop or an answer, which it no longer
can. `link` is the address of a mission's page in the web app. The T3
frontend's source declares the three in its copy of the types and reads none
of them (checked in `apps/web/src/atelier/` at the commit `architecture.md`
names).

Keeping the keys with fixed values (`false`, `false`, an empty string) was
turned down. It would make the answers byte-for-byte equal, and it would
leave three fields that are always wrong to rely on, with code and
documents to explain them. The frontend does not read them, so removing
them changes nothing it shows. Nothing else in a kept answer changes.

## A removed configuration key is refused by name

A configuration that still holds `app`, `embed_origins`, `url`,
`session_message` under `[t3]`, `private_notes_file`, `library_sources` or
`library_origins` does not load, and the refusal names the key, says what
was removed, and says to delete the line.

Ignoring them with a warning was turned down. The loader has always refused
an unknown key so that a typo is never silently ignored, and a host whose
file still says `private_notes_file` should learn that the route is gone,
not find out later. The cost is order on a host: the file is edited in the
same step as the install. atelier-lb8m and `docs/upgrade.md` say so.

## The loader refuses a listener that is not loopback

`listen` accepts `127.0.0.1` and `[::1]` with any port and refuses anything
else, a wildcard included. The installer loses `--listen`.

Taking the address out of the first host's file and leaving the loader as
it is was turned down. The read routes have no authentication, and the only
reason to listen on a network was the web app. With that gone, a network
listener serves every record of every repository to anyone who can reach
the port and serves no client that exists: a remote T3 frontend reaches the
loopback listener through T3 Code's own authenticated tunnel. A range
(`127.0.0.0/8`) was turned down because the checks that keep
`/api/programs` and the cards API on loopback compare with those two
addresses exactly, and those checks stay as they are.

## The readers in core go with their routes

`ProjectLibrary`, `PrivateNotesReader` and the private file helpers leave
`@atelier/core`, with their tests, the two examples that run them and
`docs/architecture/private-notes.md`. A helper something else still calls
stays, moved if its file goes.

Keeping them as library code was turned down. Their only callers are the
two routes, the routes' tests and those examples, and the private-notes
reader exists to read files outside any repository. Code of that kind with
no caller is a cost with no use. `project-links.ts` and `project-source.ts`
stay: `atelier open` reads them.

## News stays, without a link

The server still tells of a plan proposed or merged, in `/api/inbox` and
through `[notify] command`. The piece of news has no `link`, the notify
command gets two arguments (a title and a line of text) where it got three,
and the text no longer sends the reader to a page. The `url` key, which
existed only to build the link, is removed.

Removing notification altogether was turned down: nobody asked for that,
and the mail is still true. Pointing the link at T3 Code was turned down:
the server does not know the address of a view in the frontend.

## The host step is an item, done by the lead

atelier-lb8m is an item with no branch. The lead does it and closes it with
its result, and the mission's Result holds the evidence.

In atelier-5t88 the host steps had no item. Here the step deletes files a
revert does not bring back, so it gets a record of its own that the plan's
reviewers can read and that `show` lists as open until it is done. It is
not labelled `needs-human`: the direction already covers it.

The old install is removed only after the final build is running and
answering, in the same item. Leaving it for a later clean-up was turned
down: the direction asks for it, and two installs on one host is how a
service file gets enabled by mistake.

## Other routes no client calls are left alone

`/api/motion`, `/api/proposed`, `/api/disputed`, `/api/threads` and
`/api/checks` stay. The T3 frontend calls none of them, and once the web
app is gone no client does.

Deleting them here was turned down. The direction lists what to delete and
these are not on it, and an open item, atelier-lmwb, is about the read
behind one of them. atelier-l358 asks the question outside this mission. It
is blocked by atelier-lb8m, so that it cannot delete a route the web app
still calls while this mission waits behind its gate.

## The seven kept items

atelier-5t88 kept seven open items about what the server reads or answers.
None becomes moot:

| Item | Why it stays |
| --- | --- |
| `atelier-3zh2` | `/api/inbox` and `/api/sidebar`, which the frontend reads. |
| `atelier-h7e9` | The loose count in the missions read, which the frontend reads. |
| `atelier-vv54` | The item read drops malformed Responses lines. Its line about the web app's page and a test in `desk/` goes; the server half stays. |
| `atelier-lmwb` | The mission read restates a rule core owns. |
| `atelier-b0lx` | `[notify] command` stays. |
| `atelier-jz8q` | `/api/history` and `/api/launch`, which the frontend reads. Its line about `desk/`'s checks goes. |
| `atelier-5l1y` | About shared projections, not the web app. |

atelier-kvsh corrects the paths and checks they name. It changes no Goal.

## Words that say Desk

The documents, the log lines and the loader's refusals say `atelier-server`
or "the server". Text inside an HTTP answer stays exactly as it is, whether
in an error body or in a field of a 200 answer, and so do names in code
(`Desk`, `serveDesk`, `desk.test.ts`).

atelier-5t88 left the words in responses for this step. Rewording them here
was turned down. The promise this mission makes about the answers the
frontend reads is that three fields go and nothing else changes, and one of
those words sits in a field of an ordinary 200 answer: `t3.error` says "the
Desk's configuration has no [t3] table" when T3 Code is not configured. A
second list of permitted changes would weaken the one check every deletion
is judged against, to change words no person is confused by. A log line or
a loader's refusal is in no answer, so those are reworded. Renaming the
class and the files was turned down: it would touch most of the package for
no change anyone can observe.

## The version stays 0.13.0, and no tag is pushed

`0.13.0` is still unreleased, so each removal goes into its entry. Pushing a
tag publishes archives, which is outside this mission.

## Pace, 30 December 2026

On 30 December 2026 Sumeet closed the gate, said to finish the mission that
day, and asked to "cut all other unnecessary ceremony". The message that
passed this to the lead added that he is frustrated by work that stops to
protect against breakage a revert would fix, and named two things to drop
or allow: the second-family review, and combining items into one change
where that saves a round. The rest below is the lead's reading of it.

- Each change gets the one review Atelier requires and no other. The second
  review by another model family, which the Authority asked for on
  atelier-z5cd, atelier-ey7h, atelier-zhj8 and atelier-wyy7, is dropped on
  his instruction. It was there because atelier-5t88's second reads found
  two faults the first missed. The lead's reading of why it can go: a fault
  of that kind here shows as a server that fails to start or a route that
  stops answering, and reverting the merge and installing the earlier build
  undoes it in minutes.
- The four deletions land as one change, on atelier-z5cd's branch, each in
  commits of its own. This is the lead's choice under that instruction.
  They edit the same four files, so four branches would have run one after
  another through four reviews and four CI runs. The lead closes
  atelier-ey7h, atelier-zhj8 and atelier-wyy7 with that merge as their
  result. atelier-kt87 still merges first, by itself, so the deletions are
  judged against a test written before them.
- Nothing waits or soaks between a merge and the next step. If the server
  breaks, it is fixed or the merge is reverted.
- The two steps a revert cannot undo keep every safeguard the plan gave
  them: the bundles of unpushed clones and the copy of the old
  configuration directory, both in atelier-lb8m. His instruction said so.

Keeping the second-family review for the listener change alone was turned
down: the instruction dropped it for all four, and the loader's refusal of
a network address is covered by tests the one reviewer reads.
