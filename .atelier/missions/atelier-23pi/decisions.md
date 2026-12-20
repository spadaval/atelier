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
Check the grant and key metadata before a scan or open and again
before releasing a result. Removing either file revokes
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

## Reader and wire contract

Use a new private-notes module. Leave ProjectLibrary and all operations
on Git trees alone. Desk may name one absolute file in
`private_notes_file`. A private-only Desk is valid. With no setting,
grant nothing. Outside all workspace trees store an owner-controlled
JSON file of at most 32 KiB with exactly
`{"version":1,"grants":[{"root":"/srv/fiction","sha256":"…"}]}`.
Allow 0 to 64 entries. Roots are exact canonical absolute Linux paths.
No root may contain another, even by alias. Reject the entire file on
invalid or duplicate roots or fingerprints. Use a trusted parent path
for the grant file and a trusted local filesystem for each root.

The workspace file service supplies the client with 64 lowercase hex
digits and at most one final LF. Send just the digits. The grant stores
the lowercase SHA-256 digest of the 32 decoded bytes. Desk compares
the supplied key's digest in constant time. **Desk never reads the
workspace key.** Inspect its metadata relative to the pinned root.
Require a real `.git` directory there, on the same mount. Linked
worktrees are out of scope. Both files must be ordinary, single-link
files owned by the effective user. Require 0600 for the key and 0600
or 0400 for the grant. A trusted parent may be 0775. Check the key's
size, device, inode, mode and change time before and after. Unlinking
the key denies access. To rotate, remove the grant first, replace the
key and install the new fingerprint. Replacing only the file does
not revoke a previously supplied key while the old grant is present.

Check the actual listener and Host as for the loopback Library, with
no URL selectors. Reject every Origin, even an allowed Library origin,
and any Forwarded or X-Forwarded-* header. Use no CORS, redirects,
caching or body logging. A public listener always gives 404. On the
private endpoint accept only a POST of application/json, up to 8 KiB
of strict UTF-8, with exactly the fields of one request below.

```json
{"op":"search","root":"/srv/fiction","key":"…","query":"blue boat"}
{"op":"open","root":"/srv/fiction","key":"…","path":"Ideas/Boat.md","digest":"…"}
```

Respond with 200 and exactly one of these shapes. The examples
abbreviate secrets and digests. Use 1-based lines. Count files
successfully searched and bytes consumed. The digest is lowercase
SHA-256 over the entire unchanged file including BOM and line endings.

```json
{"hits":[{"path":"Ideas/Boat.md","title":"Blue boat","excerpt":"# Blue boat","line":1,"digest":"…"}],"files":1,"bytes":12,"incomplete":false}
{"path":"Ideas/Boat.md","text":"# Blue boat\n","digest":"…"}
```

On a disabled or unsupported private reader, missing proof, bad root,
mismatch, replacement, ambiguity, revocation or auth failure, use
404 and `{"error":"unavailable"}` with no further details. Use the
same envelope for other errors. Malformed framing may give 400
`invalid`. Only after proof, a bad query or path gives 400 `invalid`,
a changed, ineligible or absent selection gives 409 `stale`, and a
busy reader gives 503 `busy`. Never disclose a set of granted roots.

## Pinning and release

Authenticate the request against the external grant before inspecting
a requested path or revealing reader availability. The core item
provides pinned file and directory primitives and a before/after
authorization callback. Hold the **same** verified root handle across
both callbacks and the operation. Open components individually from
a held directory, including the grant's ancestors. On Linux prefer
node:fs descriptors, constants and fstat with a single component
below /proc/self/fd/N. Use no eager native library imports. Fail
closed where the required handle and mount checks are unavailable.
Exercise both Linux architectures where available. Other Desk routes
must keep working on macOS and on machines without a private grant.

Before applying any per-root limit, inspecting a note or returning
a domain error, check the pinned root and key metadata. Before
releasing *any* result including a refusal, verify the complete
grant again, its identity, the key metadata and the root's identity
and ancestors. A lost grant wins over the operation result. Require
fresh checks on every request. Release handles and locks on all exits.
Admit at most one private scan or open at once, with no queue. Yield
to ordinary Desk requests during large scans and read bounded chunks.

## Which hits count?

Walk depth first, sorting by UTF-8 filename bytes in each directory.
At any depth exclude dot names, node_modules and vendor. Skip
subtrees containing a .git file or directory. Only include names
ending in .md (ASCII case insensitive). Those policy exclusions and
ordinary unrelated files do not make coverage incomplete. Apply
the same eligibility rules on open. Never follow links or cross a
mount, including a same-device bind mount. Reject changing identities,
symlinks, multiply linked files and special files. Mark coverage
incomplete for such uncertain entries, failed inspections, invalid
names or UTF-8, unreadable eligible files and any exceeded limit.
Reject absolute, dot, empty, control, backslash and traversal
components of relative paths. Never expand shell or URL escapes.

Compare a nonblank, single-line literal by Unicode lowercase, without
normalizing the saved bytes. Keep one hit per file. Prefer a title
match at the first ATX H1 outside initial frontmatter and fenced code,
then a relative path match at line 1, then the first matching text
line. Use the filename at line 1 if no title exists. Clip previews
around a hit. Count CRLF as one break.

| Bound | Maximum |
| --- | ---: |
| Root or relative path | 1,024 UTF-8 bytes each |
| Query | 256 UTF-8 bytes |
| Components below root | 20 |
| Entries inspected, including exclusions | 12,000 |
| Eligible files attempted | 5,000 |
| File and total read | 1 MiB and 16 MiB |
| Search time | 5 seconds |
| Hits | 50 |
| Title and excerpt | 160 and 320 Unicode scalars |
| Encoded search and open response | 256 KiB and 7 MiB |

Stop at bounds, including when enumerating one wide directory.
Bound memory before sorting. A time budget cannot cancel a kernel
call stalled on storage. Use only local, operator-trusted filesystems.
