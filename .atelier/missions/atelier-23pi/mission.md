---
schema: atelier.mission
schema_version: 3
id: atelier-23pi
title: Find a private working note by its words without sharing the workspace
status: done
labels: []
lead: mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
planners:
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
ready: null
created_at: 2026-12-20T00:53:24.508Z
---

## Why

A reader remembers a phrase from a note, but forgot its filename.
[The shared Library](../atelier-936t/mission.md#result) deliberately
reads committed sources. Including working notes there would expose
local drafts to additional readers. Ordinary project search can omit
a whole directory when Git ignores it.

## Outcome

A reader who already has access to one private project can find the
latest saved note by its title, a path fragment or a few words in
the body. A result opens that file at the matching line. Sharing
another project still reveals nothing about private searches or hits.
An unsaved editor buffer is visible only to the editor.

## Success criteria

- In two fictional repositories with identical titles, find an ignored
  draft by its words, add a folder without a configuration change and
  open the right file. Demonstrate a refusal after a rename, a changed
  file and an access withdrawal.
- Exercise a real loopback listener. A missing or wrong proof, another
  root, a public listener and a browser origin get no private details.
  Search both same-title roots with different words and keys. Open
  each matching hit, then try crossed keys and paths. Show that a
  committed control still opens while neither Desk listings, shared
  Library operations nor ordinary Git search find the ignored drafts.
- Bound the scan, response and file sizes. Report omissions and measure
  time, coverage and setup work. Verify the Git index, refs and working
  files stay unchanged. Document what local trust and a saved file mean.

## Scope

Implement the [working file reader](../../items/atelier-8o79/item.md)
and its [private transport](../../items/atelier-dqn4/item.md) for a
Linux host. Keep ordinary Git search and the shared Library independent.
Client integration, writes, cross-project search, persistent indexes,
remote hosting and voice disclosure are outside this mission.

## Authority

Implement, test, review and publish to this repository under its
normal rules. Use synthetic workspaces only. Do not inspect live notes,
deploy a service, enable a grant or send a message.

## Result

A reader with an explicit workspace grant can find saved Markdown by a title, path fragment or phrase, then reopen the exact bytes at the matching line. The [working file reader](../../items/atelier-8o79/item.md#report) and [private transport](../../items/atelier-dqn4/item.md#report) landed at 8e5764e2ead6 and e5567ebb546d.

At e5567ebb546d on Linux x64, the [Desk exercise](../../../docs/architecture/private-notes.md) ran 30 loopback requests in 505 ms. It found both ignored drafts across two repositories with the same title. New folders needed no registration. Desk refused a key or hit from the other root and denied access after withdrawal. Both committed controls stayed readable. The shared reader, Desk listings and ordinary Git search revealed no draft. Git refs, indexes, modes and saved bytes stayed unchanged.

The core exercise checked 1,201 files and 6,291,636 bytes in 508 ms. Smaller file and entry budgets signalled incomplete coverage. It and the focused tests covered renames, changed files, missing proof, public listeners and requests with an Origin header. Tests simulated public sockets, mount boundaries and unsupported platforms. Linux ARM64 was untested.

Use a trusted Linux host and a normal checkout. The owner sets one grant and one private key per root. Only saved, visible Markdown participates. Hidden paths, nested Git repositories, `node_modules` and `vendor` are excluded. There is no whole-tree snapshot or recall of already delivered text. This mission added no client, deployment or permission to share material with voice or chat.

## Plan responses

- 1-wi6b.1: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
- 1-wi6b.2: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
- 1-wi6b.3: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
- 1-wi6b.4: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
- 1-uz7u.1: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
- 1-uz7u.2: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
- 1-uz7u.3: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
- 1-uz7u.4: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc

## Authorization

- Go-ahead from human for the plan at 8cc572390ca57e229ae3fa0c0e14e42999710a72, relayed by mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2, 2026-12-20T01:15:26.568Z: just implement the thing.
