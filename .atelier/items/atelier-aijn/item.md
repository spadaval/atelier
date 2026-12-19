---
schema: atelier.item
schema_version: 3
id: atelier-aijn
title: Search bounded Git Markdown and find exact incoming links with source lines
status: in_review
mission: atelier-936t
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3Acaa2f589-2bdb-40ca-b06b-ea3374dc0160
ready: null
trivial: null
caused_by: null
created_at: 2026-12-19T18:29:15.735Z
---

## Goal

A reader who remembers “amber” can find the radio decision, open the
exact file and find notes that cite it without a folder list or index.

## Ready for review

- [x] Provide core operations to list granted keys, open a link with an
      optional expected commit, search literal text or paths and find
      backlinks. Return deterministic hits with an openable address,
      project, commit, path, one-based source line and bounded excerpt.
      A path-only hit uses line 1. Fail stale opens without returning a
      different revision. Provide `follow` for a source address, required
      expected commit and raw relative href. Resolve both ends in that
      commit. Check nested paths, safe parents, encoded names, fragments
      and attempts to leave the project.
- [x] Use a single snapshot per project per call. Keep all local resolver
      checks. Test grant removal during and between requests. Unknown and
      withdrawn keys are indistinguishable. No denied source contributes
      names, counts, coverage, excerpts or hits. Verify the backlink target
      as well as every incoming source. Never enrich a citation with data
      from a source the reader cannot open. Refuse the entire in-flight
      answer on changed grants. A new read must recompute limits and counts
      from current grants. Removing one project must leave the other usable.
- [x] Bound decoded paths, tree output, individual and total bytes, files,
      projects, queries, results and excerpt length. Batch Git reads with
      no network, extensions or checkout fallback. Report incomplete
      coverage for limits or unavailable authorized sources. Keep other
      keys usable if one is offline or ambiguous. Test symlinks, submodules,
      invalid text, dirty trees, inherited Git overrides and a moved branch.
- [x] Parse actual Markdown inline and reference links, including relative
      paths, percent escapes, headings and explicit mission links. Exclude
      code examples and images. Test a whole-document query, an exact
      heading query, duplicate headings, malformed escapes, traversal,
      same basenames and the two spellings raised in 1-qgmm.2. Assert
      reference use lines. A plain target includes all valid sections and
      plain links. A heading target excludes other sections and plain links.
      Query a valid mission both ways and match both path and ID citations.
      A malformed mission never contributes a typed citation or target.
- [x] Provide a fictional reproducible exercise, including a new folder
      and a measurement link. Record hit accuracy, scan limits, time and
      process cost on at least 1,200 Markdown files totalling 6 MiB. Run
      existing link and CLI tests, new focused tests and Bun typecheck.

## Scope

Core reader, tests, examples and documentation. No separate command
language, server, live data, persisted index or new record family.

## Report

Core now finds a decision by literal text or path and finds its incoming
Markdown citations across explicitly granted Git projects. `ProjectLibrary`
exports sources, guarded open, guarded relative follow, search and backlinks.
Shared source helpers retain the portable resolver's checks and bound Git
output while it is read. No server or CLI command was added.

### Evidence

- Read the accepted mission, decisions, both item checklists and both plan
  reviews in full. The final decisions govern exact-section matching;
  whole-file citations are excluded from a heading query.
- The focused Library tests cover source revocation during open, follow,
  search and backlinks; branch movement during a scan; per-project removal;
  unknown/withdrawn parity; unavailable and ambiguous keys; dirty trees;
  inherited Git overrides; symlinks, submodules and invalid text; every scan
  budget; actual inline/reference use lines; safe relative navigation;
  duplicate headings; same basenames; validated mission/path equivalence;
  encoded ordinary `@mission` paths and rejected uppercase fragments.
- `bun examples/library/run.ts` from `ts/` creates only fictional temporary
  repositories. Its corpus has 1,200 distinct Markdown files and 6,291,600
  bytes, plus the radio decision, measurement, mission and citing notes.
  Search found 1/1 expected hits in 139 ms using 16 Git processes. Exact
  backlinks found 2/2 expected hits in 742 ms using 18 processes. Coverage
  was complete for 1,206 documents and 6,292,229 bytes. The exercise follows
  the measurement at the reported commit, adds a folder without a binding
  change, refuses a stale open, removes only the citing grant and proves
  unknown/withdrawn denials match. A 100-file cap reports incomplete coverage.
  Setup costs two repository grants and zero folder registrations. Timings
  are one Linux run, not a performance guarantee.
- Bun typecheck and all 60 focused link, Library, CLI open, CLI forms, CLI
  and component dogfood tests pass (493 assertions). The reproducible exercise is also a test.
  No new component watch path is needed: new code and fixtures stay in ts/;
  component dogfood checks validate the existing descriptor and CI routing.

### Limits and Desk choices

- Default bounds are 16 projects, 5,000 selected files, 16 MiB total content,
  1 MiB per document, 2 MiB per project tree, 256 query bytes, 200 hits,
  300 UTF-16 excerpt units and 4,096 decoded path bytes. Git processes have
  bounded output and a 10-second deadline. Limits may only be lowered.
- Search is case-sensitive and single-line. Hits are per source line, with
  path-only hits at line 1. Backlinks deduplicate multiple uses on one line.
  Sources and scan results mark omitted projects or hits as incomplete;
  per-project coverage names only current grants and uses fixed reason codes.
- Desk can wrap `ProjectLibrary` directly. It must own the binding path,
  validate strict transport requests, and discard answers on revocation or
  stale guards. `follow` requires source address, expected commit and raw
  relative href. Cross-project links use a separately authorized `open`.
- Existing `resolveProjectLink` and CLI open retain their prior behavior
  except the accepted literal-`@mission` and lowercase-fragment spelling
  decisions. Shared Git helpers now cap output and ignore ambient overrides.
- No live settings or services, heavy build, fetch, persistent index or
  project execution was used. Existing untracked target/ was left alone.
  This branch awaits independent review; it has not been merged.
