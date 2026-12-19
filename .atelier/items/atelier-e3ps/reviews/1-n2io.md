---
schema: atelier.review
schema_version: 3
round: 1
commit: 98170bae07b5dc6ecb04dd852e8878748458d8dd
reviewers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3Ad863fc47-554d-4218-9ea8-642defea017e
model: null
verdict: approve
created_at: 2026-12-19T20:02:59.484Z
---

## Summary

- **Complexity:** low — three targeted edits in `ts/packages/core/src/library.ts` (one front-matter regex update and two `split(/\r?\n/)` calls) plus two regression tests in `ts/packages/core/test/library.test.ts`, with no new moving parts.
- **Value:** medium — prevents silent backlink loss after empty YAML front matter followed by a thematic break and removes trailing `\r` characters from search and backlink excerpts on CRLF repositories, closing deferred findings `atelier-aijn/1-z5kl.1` and `1-z5kl.2`.
- **Risk of merging it:** low — narrow, read-only parsing and excerpt-splitting fix inside `ProjectLibrary` that preserves original document bytes on `open`, keeps node-based link discovery and authorization boundaries intact, and is straightforward to revert.

The value easily justifies the low complexity and risk. The change is minimal, stays strictly inside scope, and satisfies every `Ready for review` check with no findings.

**What I checked and how:**
- Audited `git diff master...98170bae07b5dc6ecb04dd852e8878748458d8dd` across `ts/packages/core/src/library.ts`, `ts/packages/core/test/library.test.ts`, and `.atelier/items/atelier-e3ps/item.md` against the item Goal, Ready for review checklist, Scope, `atelier-aijn/reviews/1-z5kl.md`, and `headingLines` in `ts/packages/core/src/project-links.ts`.
- Ran `cd ts && bun test packages/core/test/library.test.ts packages/core/test/project-links.test.ts packages/core/test/reader.test.ts packages/cli/test/open.test.ts packages/cli/test/dogfood.test.ts packages/desk/test/contract.test.ts packages/desk/test/config.test.ts packages/desk/test/programs.test.ts packages/desk/test/library.test.ts` (107 pass, 0 fail, 1,116 assertions).
- Ran `cd ts && bun run typecheck`, `atelier check` (all records and 3 component descriptors valid), and `git diff --check master...98170bae07b5dc6ecb04dd852e8878748458d8dd` (all clean).
- Ran both Library examples directly: `cd ts && bun examples/library/run.ts` (1,200 corpus files / 6,291,600 bytes; 1/1 search hit; 2/2 backlinks; new folder, revocation, and 100-file limit checks passed) and `cd ts && bun examples/library/desk.ts` (50 requests, 2 search hits, 4 whole-document backlinks, 2 heading backlinks, per-project revocation passed).
- Probed 16 additional `markdownCitations` edge cases (LF/CRLF/mixed endings, `---`/`...`, BOM with trailing spaces/tabs, empty front matter at EOF, nonempty front matter with blank lines and fake fences, unclosed front matter, 4-dash and `--- foo` first lines), verified linear-time regex performance on a ~1 MiB unclosed input (~2 ms), and checked path-only search, text search, whole/heading backlinks, and exact CRLF byte preservation on `open` in a temporary `LinkFixture`.
- Did not run compiled binary builds (`bun run build`) or touch live services, external sources, or pre-existing untracked `target/`.
