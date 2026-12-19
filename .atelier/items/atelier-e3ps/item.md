---
schema: atelier.item
schema_version: 3
id: atelier-e3ps
title: Preserve backlinks and clean excerpts in Markdown with empty front matter or CRLF
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-19T19:59:49.044Z
---

## Goal

Taken from deferred finding atelier-aijn/1-z5kl.1, in .atelier/items/atelier-aijn/reviews/1-z5kl.md:

> Finding 1: Useful: Empty YAML front matter in markdownCitations swallows links up to the next thematic break
> Recommendation: defer
>
> In `ts/packages/core/src/library.ts:74`:
>
> ```ts
> const markdown = text.replace(/^\uFEFF?---[^\S\n]*\r?\n[\s\S]*?\n(?:---|\.\.\.)[^\S\n]*(?:\n|$)/, (front) => front.replace(/[^\n]/g, " "))
> ```
>
> Because `[\s\S]*?\n` requires a second newline after the opening `---\n`, an empty YAML front matter block (`---\n---\n`, or CRLF `---\r\n---\r\n`) does not close on line 2. If the document later contains any `---` thematic break, the regex matches from line 1 through that divider and blanks every line in between, silently dropping valid incoming citations with `incomplete: false`.
>
> Reproduced against `ProjectLibrary.backlinks` with a fictional note `---\r\n---\r\n[Link](atelier://kite/docs/Crlf.md)\r\n\r\n---\r\nEnd\r\n`: `backlinks` returned `[]` (while `headingLines` in `ts/packages/core/src/project-links.ts:61-65` correctly closes empty front matter on line 2 and finds headings on line 3). Making the body group optional (`(?:[\s\S]*?\n)?`) aligns `markdownCitations` with `headingLines`.

An ordinary Markdown citation after an empty YAML header must survive
another horizontal rule. Show each search and backlink excerpt without
a trailing carriage return. This covers the related finding 1-z5kl.2.

## Ready for review

- [x] Demonstrate the missing link on committed Markdown with an empty
      header and a later rule. Check LF, CRLF, both closing markers,
      leading BOM and a link inside nonempty front matter.
- [x] Verify backlink and search line numbers and exact excerpts, and
      preserve the original bytes when opening the result.
- [x] Run core, link and Desk Library tests, the real Desk trial,
      typecheck and repository checks.

## Scope

Keep node-based link discovery and the authorization boundary. No API,
configuration, desktop or live service changes.


## Report

The empty header consumed both newlines before looking for its end.
The next rule then hid the first citation. The parser now checks the
opening line ending without consuming it. Search and backlinks split
on LF or CRLF for excerpts and keep the committed text for open.

Both new checks failed before the fix. With it, 96 Bun tests passed
(1,230 assertions) across the core reader, CLI open and dogfood, Desk
contract, config, programs and Library suites. The TypeScript check
in ts, atelier check and git diff --check passed. Both Library
examples passed. The loopback trial made 50 requests, counted four
whole-document and two exact-heading backlinks, and withdrew each
project separately. No source or service configuration changed.
