# Opening a project reference

## What identifies a target after a move?

Use an environment-independent project key, a repository-relative Markdown
path and an optional heading fragment. Use a mission ID for a mission.
For example, [the radio decision](atelier://kite/docs/Power%20plan.md#dusk)
and [the mission](atelier://kite/@mission/kite-q123) can live in an ordinary
note. Within a checkout keep ordinary relative links.

A name change breaks a path. Repair the incoming link explicitly. Stable
document IDs cost a write to every target or a separate maintained map.
Similarity and Git rename guesses can silently follow a copy. An ambiguous
heading is a failed lookup. Document the supported subset of Markdown
rather than guessing what a renderer would do.

## Which source can answer for a project?

Only a reader-supplied local binding can name the checkout and branch for
a key. Check it on each read. Require one unambiguous choice and return
the same public response for an unknown or ungranted key. Report an
authorized disconnected source separately from a broken link.

Desk's origin identity helps match known remotes but a repository can
have no remote or several clones with that identity. An origin, a folder
name, permission to execute an extension and permission to read program
summaries each fail to establish a document grant. Do not infer one.
The mapping belongs outside the source repositories.

## What proves where a reader landed?

Read regular Git blobs at one commit. Return its ID, the project, the
repository-relative destination, the matching line where relevant and
the source text. A mission must agree with its directory and the tracker
record schema. Its title alone omits the acceptance criteria. Do not
consult the working tree on failure or let a document select another ref.

At 6243ce498, two Git repositories named `project` held a return note and
a radio project. The sibling link in the note opened. Installed Atelier
0.13.0 rejected both full destinations above as unknown records even in
the right repository. Looking up `kite-q123` by hand gave its title.
Finding the decision and the success criterion required opening the
files separately. The target remained clean.

## Limits of the first reader

A Markdown hit returns the whole file and, for a fragment, the line of
the unique matching heading. Ignore front matter and fenced code. Reject
fragments on typed missions. Read only the bound branch, so a proposed
mission on another branch is absent.

Refuse more than one binding for the requested key. An unrelated duplicate
must not select a different source. Reject nested paths where Git would
silently find a parent checkout. The operator must maintain the local
binding if the entire repository is replaced in place. A directory and
branch alone cannot establish continuity across that replacement.
