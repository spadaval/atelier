# Search saved files under one private grant

## What can a reader find?

A literal case-insensitive query matches a substring of the relative
path, the first ATX H1 or a line of saved text. Use the filename as the
fallback title. Return a relative path, title, excerpt, one-based line
and digest of the saved bytes. Choose a single useful hit per file.
Opening takes the path and digest and returns exact UTF-8 text.

Search ordinary visible Markdown under one explicitly approved private
repository, including ignored and untracked notes. Adding a directory
requires no registration. Skip hidden components, dependencies and
nested repositories. Reject symlinks, device files, hardlinks, mount
escapes, paths outside the root and changes of identity during a read.
Use pinned directory handles on Linux, including for ancestor checks.
Treat text as data. Never run Git commands, hooks or project programs.

A separate scanner is necessary because [the shared reader](../../../ts/packages/core/src/library.ts)
walks Git trees. Scanning the selected root afresh avoids the need to
invalidate an index after a missed file event. Bound all work, including
directory entries, depth, file and total bytes, time, concurrent requests
and output size. Start with 5,000 files and 16 MiB in aggregate. On
truncation or a read error mark the result incomplete. Include bounded
coverage information. Do not equate a partial search with absence.

## What gives a reader access?

A general local application can connect to a loopback port. A browser
origin list alone cannot distinguish one workspace from another. Keep
this grant independent of every existing Desk route and config list.

Use a dedicated POST /api/private-notes on actual loopback only. Reject
Origin, forwarded headers, public sockets, query strings and unapproved
Host values. Require bounded, exact UTF-8 JSON, no credentials in URLs,
no CORS and no-store on every response. Never log requests or responses.

The operator names an optional owner-only local grant file outside the
checkout. It binds the exact canonical root and the SHA-256 fingerprint
of an independent random 32-byte key. Store the lowercase hex key in
the corresponding normal checkout's private `.git/atelier-private-reader`
file with mode 0600. Only an explicit private read should ask the
workspace file service for that key. Never derive a credential from
a document or let a repository authorize itself. A client presents the
key and its exact workspace root inside the authenticated tunnel.
Validate both files, owner, permissions, root and proof before a scan or
open and again before releasing a result. Removing either file revokes
access. Treat ambiguous grants, mismatch, changed root or missing proof
like unknown access. Do not offer a list of roots.

The key grants access to the whole visible Markdown tree of that
private project. Enable this only for a trusted workspace and OS user,
a trusted Desk listener and a trusted file reader on the same machine.
A key must not cross an untrusted port forward. Protect both the local
configuration and the client. This protects a private project from
ordinary Desk clients. It cannot confine a process that already has
the owner's filesystem authority.

## What happens if a note changes?

Detect changed pages and directories during a scan, skip inconsistent
hits and report incomplete coverage. Recheck the saved bytes at open.
Refuse a changed, deleted or renamed hit and search again. A digest
identifies bytes. Recheck the grant on each read. A walk has no atomic tree
snapshot and cannot see an unsaved editor buffer. A client must clear
received data when hidden, revoked, disconnected or on workspace change.
A later denial cannot retract previously delivered bytes.
