---
schema: atelier.review
schema_version: 3
round: 1
commit: a1ff40181506649d3b9b6c52cf212b24849e9429
reviewers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3A9ca185ed-b037-40d1-b20b-05fa642f3aae
model: gemini-4-neon
verdict: approve
created_at: 2026-12-19T21:25:06.464Z
---

## Summary

- **Complexity:** low — one self-contained example under `ts/examples/decision-notes/` (111-line script, two plain Markdown starters, test, fictional exercise, and README) plus a `ts/README.md` link and an already-locked `mdast-util-from-markdown` devDependency entry; no shipped package or CLI changes.
- **Value:** medium — gives writers starting plain decision notes in a new or existing folder a copyable layout and an opt-in citation/next-check check without requiring folder registration, record schemas, or hooks.
- **Risk of merging it:** low — purely optional example that reads only caller-specified files, never follows links or touches Git state, and is cheap to edit or revert if anything misbehaves.

The value justifies the low complexity and risk. Every `Ready for review` line and scope constraint holds, with only two minor edge-case findings worth deferring.

**What I checked and how:**
- Audited the full diff (`git diff master...a1ff40181506649d3b9b6c52cf212b24849e9429`) across all 10 changed files against the item Goal, Ready for review checklist, Scope, `ts/packages/core/src/library.ts` (`markdownCitations`), and `ts/packages/core/src/project-links.ts` (`parseProjectAddress`).
- Ran `cd ts && bun install --frozen-lockfile`, `bun run typecheck`, `bun test examples/decision-notes/notes.test.ts` (9 pass, 0 fail, 64 assertions), `bun test packages/core/test/library.test.ts packages/core/test/project-links.test.ts` (30 pass, 0 fail, 224 assertions), and `bun examples/decision-notes/run.ts` (both default `TMPDIR` and a symlinked `TMPDIR`).
- Ran `atelier check` (every record and all 3 component descriptors valid) and `git diff --check master...a1ff40181506649d3b9b6c52cf212b24849e9429` (clean).
- Executed the README's copyable `mktemp -d` + `set -C` shell snippet verbatim and verified the `../../README.md#portable-project-links` anchor in `ts/README.md`.
- Probed additional `checkDecision` and `starter` edge cases with `bun -e`: autolinks, Setext headings, BOM without front matter, CRLF empty front matter, mission and uppercase-fragment addresses, list/blockquote/subheading combinations, duplicate headings, print-then-check heading override roundtrips, and angle-bracket destinations with spaces.
- Did not run compiled binary builds (`bun run build`), full repository test suites outside the targeted files, or touch live settings, external sources, or the pre-existing untracked `target/` directory.

## Finding 1: Useful: Sequential heading replacement in starter() swaps sections when --evidence-heading is "Next check"

Recommendation: defer

In `ts/examples/decision-notes/notes.ts:65-66`:

```ts
text = text.replace(/^## Evidence$/m, () => `## ${headings.evidence ?? defaults.evidence}`)
  .replace(/^## Next check$/m, () => `## ${headings.next ?? defaults.next}`)
```

When a caller runs `print decision --evidence-heading "Next check" --next-heading Revisit` (or swaps the two default names), the first `.replace()` rewrites line 9 from `## Evidence` to `## Next check`, and the second `.replace()` then matches that newly rewritten line 9 instead of the original `## Next check` at line 19. The printed starter ends up with `## Revisit` above the evidence citations and `## Next check` above the next-check prose, so running `check` with the same heading flags immediately fails on the printed starter (`line 19: "Next check" needs a Markdown citation (inline or reference).`).

Using a single-pass replacement (for example, `text.replace(/^## (Evidence|Next check)$/gm, (_, name) => ...)`) avoids the collision. Because renaming the evidence section literally `"Next check"` is uncommon in normal use, this can be deferred.

## Finding 2: Useful: Angle-bracket destinations with leading or only spaces bypass nonempty and malformed-Atelier checks

Recommendation: defer

In `ts/examples/decision-notes/notes.ts:33` and `:52`:

```ts
if (/^atelier:/i.test(citation.href) && !parseProjectAddress(citation.href)) {
...
if (evidence && !citations.some((citation) => citation.href && citation.line > evidence.line && citation.line < evidence.end)) {
```

In CommonMark, angle-bracket link destinations preserve spaces in mdast's `url`: `[Empty](<   >)` produces `href: "   "` and `[Bad](< atelier://Kite/a.md>)` produces `href: " atelier://Kite/a.md"`. Because line 52 checks raw `citation.href` truthiness rather than `citation.href.trim()`, `[Empty](<   >)` passes as a nonempty evidence citation; because line 33 tests `/^atelier:/i` without trimming leading whitespace, `[Bad](< atelier://Kite/a.md>)` bypasses the malformed-address check (even though `parseProjectAddress` rejects spaces). Checking `citation.href.trim()` in the scheme match and nonempty predicate while still validating the raw `citation.href` with `parseProjectAddress` closes both cases.
