# Finding the source of a decision

## How should the reader discover links?

Scan explicitly shared Git trees on demand. Pin one commit per project.
Open a hit only if the project is still readable and its branch still
names that commit. Recheck bindings after a scan. A new folder works
immediately and revocation needs no index purge. A persistent index would
cost less on a second read but add invalidation and access state to this
first test.

Use the [reader's checks](../../../ts/packages/core/src/project-links.ts)
and the [batch approach](../../../ts/packages/core/src/git.ts) with
limits on input, tree output, object sizes and results. The existing
batch helpers buffer output and inherit Git settings. Direct reuse
without those limits would let a large tree or unrelated repository
overrides affect the reader.

Parse Markdown links. Literal string search alone would count examples
in code and miss relative links or reference definitions. Resolve a
relative link from its source file. Link to a heading for an exact
section or to the whole document for any incoming section. Do not
silently turn an ambiguous heading into a file match.

Use one core resolver to normalize a relative Markdown href from a source
address and its expected commit. Both the core reader and Desk offer
`follow` with those inputs. Reopen the source at the guard, then read the
destination in that same project and commit. The client obtains hrefs
from Markdown, including reference definitions. Accept literal parent
segments only within the repository. Reject schemes, absolute paths,
queries, encoded traversal and malformed escapes. A cross-project link
uses `open` on its own portable address and needs its own grant.

For backlinks compare the canonical project and resolved file. A query
without a heading includes whole-file references and references to valid
sections. A query with a heading includes only references to that exact,
unique section. Count a reference link on its use line, not the line of
its definition. A mission address and the path of its file are equivalent
only after validating the mission at this commit. Without that validation
a path remains ordinary Markdown and an explicit mission link fails.

Keep `@mission` reserved only as a literal first path component.
An encoded spelling denotes an ordinary filename. Reject a heading
fragment that cannot be a canonical slug. Both ambiguities came from
the [first reader review](../../items/atelier-8ic9/reviews/1-qgmm.md).

## Which clients may see the answer?

Use a separate optional `library_sources` setting for the operator's
binding file. Reuse the program reader's listener check and the host
check. Only the server knows which socket accepted the request. A local
process or authenticated T3 tunnel reaching that socket is trusted to
read the selected projects. Do not opt in on a shared host without that
trust. A checkout, origin, extension or program summary grants nothing.

Use a JSON POST for this read so a search phrase, title or private path
never becomes part of a URL. Same-origin pages and local non-browser
clients need no CORS. A separate exact `library_origins` list may opt in a
desktop or development frontend on loopback. Reject null, wildcard and
unlisted origins. Support the same exact HTTP(S) and desktop origin
spellings as `read_origins`, including `t3code://app` and
`t3code-dev://app`. An absent Origin gets no CORS headers. Use a tunnel
for a desktop client that strips Origin. Require an allowed loopback Host
even if configured hosts include network names. Reject Forwarded and
X-Forwarded headers on this route. A public integration read would expose documents on
other listeners. Reusing the public origin list would expand existing
grants silently.

## What is a record?

Search ordinary committed Markdown and show the matching line. Only an
explicit `@mission` link identifies a mission. Verify it with the existing
schema and directory check. Never infer item, program or mission semantics
from a similar title, YAML key or folder name. The built-in program reader
already has separate rules for structured summaries. Treating those
summaries as a document grant would expose unrelated writing.
