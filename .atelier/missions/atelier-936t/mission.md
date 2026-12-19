---
schema: atelier.mission
schema_version: 3
id: atelier-936t
title: Find a decision and its incoming links across explicitly shared Git projects
status: open
labels: []
lead: mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
planners:
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
ready: null
created_at: 2026-12-19T18:29:09.219Z
---

## Why

On 19 December 2026 the owner asked to find a decision, its supporting
evidence and the next step beside a conversation. The [routing trial](../atelier-wrx4/mission.md#result)
proved a reader can open a known link. On master at 5b1ed976 that reader
cannot search for the decision or tell which notes refer to it. Doing
either by walking sibling folders ignores the reader's access choices.

## Outcome

A Library client can discover a decision in an ordinary Markdown file
and follow incoming links to the notes and delivery records that cite
it. An operator grants read access project by project. Removing that
grant removes the project's files and hits from the next read.

## Success criteria

- Repeat the fictional radio exercise on two explicitly shared projects.
  Start with a search phrase instead of a known path. Open the decision at
  the reported revision and follow the supporting measurement in that
  project. Find a citation in a note in the second project. Add a folder
  without changing configuration.
- Exercise the real loopback Desk with no browser cache or persisted index.
  Withdraw a grant between reads. An unknown key and a withdrawn one must
  give the same denial. No title, text, hit, count or backlink from that
  source may survive. The remaining project must still give its own hits.
  Refuse ambiguous bindings and disconnected targets
  without falling back to a checkout. Leave the existing public routes,
  integration origins and program summaries unchanged.
- Measure the work for one representative fictional repository and report
  incomplete scans. Verify focused tests, component descriptors and Bun
  typecheck. Record a reproducible example and the cost of setup.

## Scope

Build a read-only Markdown search and backlink reader in core, then an
explicitly opted-in Desk endpoint. Reuse the local address resolver,
including its access rules and ordinary relative Markdown links. Show the
project, immutable revision, document and line. Preserve explicit mission
identity. Browser integration, remote deployments, write tools, persistent
indexes and a wider typed record vocabulary are separate work.

## Authority

Implement, test, review and publish to this repository under its normal
rules. Use fictional repositories only. Do not activate a live reader,
change local grants, fetch a linked source or execute project content.

## Result

A reader found the decision in one project and the two heading citations
across both projects. It opened the pinned result, followed the relative
link and refused an old hit after the branch moved. This took two grants
and no folder registrations. Removing either grant left the other usable.

The core landed at cbe78ed1 and Desk at c7f1052d. At c02c2244 the
independent acceptance run passed 96 focused tests, both typechecks,
all three component checks and both examples in `ts/examples/library/`.
Search found 1 of 1 expected hits in 107 ms with 16 Git processes.
Backlinks found 2 of 2 in 762 ms with 18. The background corpus was
1,200 files and 6,291,600 bytes. The 100-file limit reported incomplete
coverage. Across 50 loopback requests the Desk trial found four whole
document and two exact heading citations with no public repositories.

A separate two-project trial confirmed that disabling, removing or
reversing grants did not expose a withdrawn hit, citation or coverage
entry. The empty front matter and CRLF fixes in atelier-e3ps preserved
line numbers, original bytes and excerpts. Disconnected and ambiguous
sources refused to open. An unrelated public repository stayed visible.

This is a bounded, read-only Git scan. The operator opts in on loopback.
Trusted local callers can read it. There is no persistent index or live
deployment here. Already delivered bytes remain the client's responsibility.

## Plan responses

- 1-0r80.1: fixed in 94078abe3af24ca1878bc9f8588b1f07ebb2f680
- 1-0r80.2: fixed in 94078abe3af24ca1878bc9f8588b1f07ebb2f680
- 1-fpzb.1: fixed in 94078abe3af24ca1878bc9f8588b1f07ebb2f680
- 1-fpzb.2: fixed in 94078abe3af24ca1878bc9f8588b1f07ebb2f680
- 1-fpzb.3: fixed in 94078abe3af24ca1878bc9f8588b1f07ebb2f680

## Authorization

- Go-ahead from human for the plan at 6d03a930926e35e3d0f0ebac7ad2f4ae4960e415, relayed by mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2, 2026-12-19T18:42:05.408Z: just implement the thing.
