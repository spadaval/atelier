---
schema: atelier.item
schema_version: 3
id: atelier-aijn
title: Search bounded Git Markdown and find exact incoming links with source lines
status: building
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

- [ ] Provide core operations to list granted keys, open a link with an
      optional expected commit, search literal text or paths and find
      backlinks. Return deterministic hits with an openable address,
      project, commit, path, one-based source line and bounded excerpt.
      A path-only hit uses line 1. Fail stale opens without returning a
      different revision. Provide `follow` for a source address, required
      expected commit and raw relative href. Resolve both ends in that
      commit. Check nested paths, safe parents, encoded names, fragments
      and attempts to leave the project.
- [ ] Use a single snapshot per project per call. Keep all local resolver
      checks. Test grant removal during and between requests. Unknown and
      withdrawn keys are indistinguishable. No denied source contributes
      names, counts, coverage, excerpts or hits. Verify the backlink target
      as well as every incoming source. Never enrich a citation with data
      from a source the reader cannot open. Refuse the entire in-flight
      answer on changed grants. A new read must recompute limits and counts
      from current grants. Removing one project must leave the other usable.
- [ ] Bound decoded paths, tree output, individual and total bytes, files,
      projects, queries, results and excerpt length. Batch Git reads with
      no network, extensions or checkout fallback. Report incomplete
      coverage for limits or unavailable authorized sources. Keep other
      keys usable if one is offline or ambiguous. Test symlinks, submodules,
      invalid text, dirty trees, inherited Git overrides and a moved branch.
- [ ] Parse actual Markdown inline and reference links, including relative
      paths, percent escapes, headings and explicit mission links. Exclude
      code examples and images. Test a whole-document query, an exact
      heading query, duplicate headings, malformed escapes, traversal,
      same basenames and the two spellings raised in 1-qgmm.2. Assert
      reference use lines. A plain target includes all valid sections and
      plain links. A heading target excludes other sections and plain links.
      Query a valid mission both ways and match both path and ID citations.
      A malformed mission never contributes a typed citation or target.
- [ ] Provide a fictional reproducible exercise, including a new folder
      and a measurement link. Record hit accuracy, scan limits, time and
      process cost on at least 1,200 Markdown files totalling 6 MiB. Run
      existing link and CLI tests, new focused tests and Bun typecheck.

## Scope

Core reader, tests, examples and documentation. No separate command
language, server, live data, persisted index or new record family.
