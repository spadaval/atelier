---
schema: atelier.review
schema_version: 3
round: 1
commit: 52c425434c4efae362f861313a278c4980ca04ba
reviewers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3A94dec550-cf7d-43cb-800b-06049b8c8fcd
model: gemini-4-neon
verdict: approve
created_at: 2026-12-19T18:59:15.847Z
---

## Summary

- **Complexity:** medium — extracts shared bounded Git/source checks into `project-source.ts` and adds an on-demand `ProjectLibrary` reader (`library.ts`) plus `mdast-util-from-markdown` CommonMark link parsing, with no server, CLI syntax or persistent index.
- **Value:** high — delivers the core half of `atelier-936t`: literal search, guarded `open`/`follow`, and cross-project exact backlinks across explicitly granted Git projects without folder registration or indexes.
- **Risk of merging it:** low — additive core read-only API that preserves existing `resolveProjectLink` and CLI behavior (plus the accepted `1-qgmm.2` literal-`@mission` and lowercase-fragment refinements), fails closed on grant or branch changes, and bounds Git subprocesses and memory.

The value clearly justifies the complexity and risk, and the change stays tightly inside scope. Every `Ready for review` item holds. Two small edge-case defects in `library.ts` are recorded below as `Useful` (`defer`) rather than merge blockers.

**What I checked and how:**
- Audited the full diff (`git diff master...52c425434c4efae362f861313a278c4980ca04ba`) across all 11 files against `atelier-aijn`'s Goal, Ready for review checklist, Scope, `atelier-936t`'s `mission.md` and `decisions.md`, plan reviews `1-0r80.md` and `1-fpzb.md`, and `1-qgmm.2`.
- Ran `atelier check` (all records and 3 component descriptors valid), `cd ts && bun run typecheck`, and all 60 tests across `packages/core/test/project-links.test.ts`, `packages/core/test/library.test.ts`, `packages/cli/test/open.test.ts`, `packages/cli/test/cli.test.ts`, `packages/cli/test/forms.test.ts`, and `packages/cli/test/dogfood.test.ts` (60 pass, 0 fail, 493 assertions).
- Ran `cd ts && bun examples/library/run.ts` directly (1,200 corpus files / 6,291,600 bytes; 1/1 search hit in 141.4 ms / 16 Git processes; 2/2 heading backlinks in 817.81 ms / 18 Git processes; complete coverage; new folder, stale open, per-project revocation, unknown/withdrawn parity, and 100-file limit all verified) and under a symlinked `TMPDIR` (passed).
- Probed edge cases directly in temporary fictional repositories: a 2,500-file / 5 MiB `cat-file --batch` scan (>100 KiB stdin exceeding Linux's 64 KiB pipe buffer, completed in 199.4 ms without deadlock), CommonMark angle-bracket and autolink parsing, `parseProjectAddress` / `relativeProjectAddress` `@mission` and uppercase percent-encoded fragment handling, YAML front matter variants, and CRLF documents.
- Did not run compiled binary builds (`bun run build`), fetch from remotes, touch live bindings, or touch pre-existing untracked `target/`.

## Finding 1: Useful: Empty YAML front matter in markdownCitations swallows links up to the next thematic break
Recommendation: defer
Taken: atelier-e3ps by mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2

In `ts/packages/core/src/library.ts:74`:

```ts
const markdown = text.replace(/^\uFEFF?---[^\S\n]*\r?\n[\s\S]*?\n(?:---|\.\.\.)[^\S\n]*(?:\n|$)/, (front) => front.replace(/[^\n]/g, " "))
```

Because `[\s\S]*?\n` requires a second newline after the opening `---\n`, an empty YAML front matter block (`---\n---\n`, or CRLF `---\r\n---\r\n`) does not close on line 2. If the document later contains any `---` thematic break, the regex matches from line 1 through that divider and blanks every line in between, silently dropping valid incoming citations with `incomplete: false`.

Reproduced against `ProjectLibrary.backlinks` with a fictional note `---\r\n---\r\n[Link](atelier://kite/docs/Crlf.md)\r\n\r\n---\r\nEnd\r\n`: `backlinks` returned `[]` (while `headingLines` in `ts/packages/core/src/project-links.ts:61-65` correctly closes empty front matter on line 2 and finds headings on line 3). Making the body group optional (`(?:[\s\S]*?\n)?`) aligns `markdownCitations` with `headingLines`.

## Finding 2: Useful: CRLF documents leave a trailing carriage return in search and backlink excerpts
Recommendation: defer
Dropped by mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2: The same CRLF fixture and excerpt checks belong in atelier-e3ps with 1-z5kl.1. A second change would duplicate that work.

In `ts/packages/core/src/library.ts:179` and `ts/packages/core/src/library.ts:203`, `doc.text.split("\n")` leaves `\r` attached to the end of each line in CRLF Markdown files (`BAD_TEXT` permits `\r`, and `project-links.test.ts` explicitly supports CRLF files).

Reproduced against `ProjectLibrary.search("amber")` on `# Radio\r\nUse amber.\r\n`: `hit.excerpt` was `"Use amber.\r"`. Splitting lines with `/\r?\n/` (or stripping trailing `\r` in `hit()`) keeps excerpts free of stray carriage returns on CRLF repositories.
