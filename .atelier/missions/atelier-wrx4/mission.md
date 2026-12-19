---
schema: atelier.mission
schema_version: 3
id: atelier-wrx4
title: Follow project links to Markdown headings and missions without registering folders
status: open
labels: []
lead: mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
planners:
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
ready: null
created_at: 2026-12-19T17:24:26.533Z
---

## Why

On 19 December 2026 the owner asked Atelier to handle links and routing
between projects while keeping Markdown usable without registering each
folder. Today a reader has to find the checkout, decode the path and look
up the mission separately. A wrong guess can open a different project.

## Outcome

A reader can follow a project link to a Markdown heading or a mission at
one authorized local Git revision and see the source. A new folder needs
no setup. A reference grants no access and writes nothing to the target.

## Success criteria

- From outside Git, use the CLI to resolve project links to a decision,
  its heading and its mission in two disposable repositories with the
  same basename. Compare the old failure with the new result. Verify the
  revision and contents against Git. Open a file in a new folder without
  changing the mapping. Separately open the same-folder relative link
  in a plain reader as a control.
- In the same trial move a checkout, duplicate a mapping, rename a document,
  disconnect the target and withdraw access after a successful read.
  Show that the wrong checkout never opens and no denied result reveals
  target metadata or contents. Check both Git trees for unintended writes.
- Run the focused Bun tests and typecheck in `ts`. Include a reproducible
  example and the cost of repairing a broken link. This proves local reads.
  Remote access, client rendering and long-term human recall remain untested.

## Scope

The enabler is a two-repository fixture with fictional records. Delivery is
one read-only path from a Markdown destination through an explicit local
source selection to Git and back to the CLI. Keep it reusable by other
readers. Leave search, backlinks, templates, editing, hosted APIs and
automatic rename tracking for separate work.

## Authority

The lead may choose reversible syntax, an opt-in local mapping and bounded
read behavior. The owner retains product direction, new access grants,
credentials, spend, deployment and any destructive changes. Use synthetic
fixtures. Do not scan machines, fetch missing content, run project code,
publish notes or expand Desk's grants.

## Result

From outside either fictional checkout, `atelier open` read a Markdown
heading and a mission at the bound commit. The two manual lookups needed
by `show` disappeared. The [trial](../../../ts/examples/project-links/run.ts)
and an independent check of c8d6b048 passed with two checkouts of the same
name. A new folder cost no setup, a moved checkout cost one local binding
edit and a document rename required editing each incoming path.

A duplicate binding failed only for that key. An offline source reported
unavailable. Revocation returned exactly the denial for an unknown project.
Neither Git tree changed. The same-folder link still opened in an editor.

One review round on atelier-8ic9 took 7 minutes 39 seconds from submission
to the conditional verdict. The fixture now resolves its temporary root,
also on hosts with symlinked temporary directories. All 47 focused tests,
typecheck and 18 tests under a symlinked temporary directory passed after
the fix. There were no later blocking findings.

This covers local committed Markdown and missions only. A different
repository at the same authorized path and branch is outside this check.
See 1-qgmm.2 for remaining spelling and reserved path questions. Search,
backlinks, client rendering, remote access and human recall need their own
evidence.

## Plan responses

- 1-0e9f.1: fixed in 600e74d44a7c77b7f2e4953a37716e8c249d8247
- 1-0e9f.2: fixed in 600e74d44a7c77b7f2e4953a37716e8c249d8247
- 1-cwy4.1: fixed in c700080f874fb496f86705dfae60f158b39efa40
- 1-cwy4.2: fixed in c700080f874fb496f86705dfae60f158b39efa40
- 1-cwy4.3: fixed in c700080f874fb496f86705dfae60f158b39efa40
- 1-cwy4.4: fixed in c700080f874fb496f86705dfae60f158b39efa40

## Authorization

- Go-ahead from human for the plan at d86d69d92b99c78b8e9c27f5f200e35f8feae959, relayed by mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2, 2026-12-19T17:38:00.583Z: just implement the thing.
