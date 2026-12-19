---
schema: atelier.review
schema_version: 3
round: 1
commit: cf998efd10a255bc4e6b67ede57d0f4e561b8752
reviewers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3A6d658b67-52b8-45ee-be42-bedf3e2421e5
model: gemini-4-neon
verdict: conditional
created_at: 2026-12-19T17:53:09.526Z
---

## Summary

- **Complexity:** medium — adds a reusable read-only project link resolver (`resolveProjectLink` and `parseProjectAddress` in `@atelier/core`), the `atelier open` CLI command, and a two-repository synthetic trial and focused test suite without modifying existing record schemas, write paths, or Desk grant semantics.
- **Value:** high — delivers the `atelier-wrx4` outcome: opening portable Markdown, heading, and mission destinations from outside Git at one authorized local revision without registering folders or widening grants.
- **Risk of merging it:** low — additive read-only path that fails closed with static messages, strips ambient `GIT_*` overrides, checks blob mode and 1 MiB size before `cat-file`, and touches no existing lifecycle, merge, or Desk behavior.

The value justifies the complexity and risk, and the implementation stays tightly within scope. One portability defect in the shared synthetic fixture breaks the tests and CLI example on macOS (or any host with a symlinked `TMPDIR`), so this round is conditional on fixing it.

**What I checked and how:**
- Audited the full diff (`git diff master...cf998efd10a255bc4e6b67ede57d0f4e561b8752`) across all 12 files against `atelier-8ic9`'s Goal, Ready for review checklist, Scope, `atelier-wrx4`'s mission charter, and `ts/atelier-component.toml`.
- Verified `atelier check`, `cd ts && bun run typecheck`, `cd ts && bun examples/project-links/run.ts`, and all 47 tests across `packages/core/test/project-links.test.ts`, `packages/cli/test/open.test.ts`, `packages/cli/test/cli.test.ts`, `packages/cli/test/forms.test.ts`, and `packages/cli/test/dogfood.test.ts`. All passed on Linux.
- Tested the fixture and automated tests under a symlinked `TMPDIR` (matching macOS's `/var/folders/...` -> `/private/var/folders/...` layout), reproducing failures in `examples/project-links/run.ts` and 13 of 18 tests across `project-links.test.ts` and `open.test.ts`.
- Probed `parseProjectAddress` edge cases directly with `bun -e` for uppercase heading fragments and percent-encoded or non-leading `@mission` path segments.
- Checked `resolveProjectLink`'s Git command arguments and environment isolation (`--no-pager`, `-c core.fsmonitor=false`, stripping `GIT_*`, `GIT_OPTIONAL_LOCKS=0`, `GIT_NO_LAZY_FETCH=1`, `GIT_NO_REPLACE_OBJECTS=1`, `GIT_LITERAL_PATHSPECS=1`), revocation/denial parity, checkout-root checks, and size-before-read ordering.

## Finding 1: Important: LinkFixture omits realpathSync, breaking tests and the CLI example when TMPDIR contains a symlink

Recommendation: fix now

In `ts/examples/project-links/fixture.ts:37`:

```ts
readonly dir = mkdtempSync(join(tmpdir(), "atelier-project-links-"))
```

`resolveProjectLink` (`ts/packages/core/src/project-links.ts:150`) intentionally rejects any binding whose `root` is not already canonical (`await realpath(root) !== root`). Because `LinkFixture` does not canonicalize `this.dir` with `realpathSync(...)`, every host where `os.tmpdir()` passes through a symlink — including macOS (`/var` -> `/private/var`), a platform Atelier ships and tests for — produces non-canonical `this.radio` and `this.notes` roots in `sources.json`, causing `resolveProjectLink` to return `invalid_source`.

Reproduced on Linux with a temporary symlinked `TMPDIR`: `bun examples/project-links/run.ts` fails at line 46 (`hit.ok === false`), and `bun test packages/core/test/project-links.test.ts packages/cli/test/open.test.ts` fails 13 of 18 tests with `kind: "invalid_source"`. Other fixtures in `ts/` (such as `ts/packages/cli/test/eval.test.ts:1156`) wrap `mkdtempSync` in `realpathSync` for this reason. Wrapping `mkdtempSync(...)` in `realpathSync(...)` in `ts/examples/project-links/fixture.ts:37` resolves the issue.

## Finding 2: Useful: parseProjectAddress accepts unmatchable uppercase heading fragments and dispatches @mission after percent-decoding

Recommendation: defer

Two minor grammar inconsistencies in `ts/packages/core/src/project-links.ts`:

1. Lines 40–41 validate heading fragments with `/^[\p{L}\p{N}_-]+$/u`, which accepts uppercase letters (such as `atelier://kite/docs/Power%20plan.md#Dusk`), while `headingLines` (lines 103–104) lowercases every heading title before comparing `key === slug`. Any uppercase fragment therefore parses as valid, reads the repository and blob, and always returns `heading_not_found` even when `## Dusk` exists. Either reject non-lowercase fragments in `parseProjectAddress` (`heading !== heading.toLowerCase()`) or document and normalize them consistently.
2. Lines 27–38 allow the literal `"@mission"` exception in every path segment (`part !== "@mission"`) and check `parts[0] === "@mission"` after `decodeURIComponent`. As a result, `atelier://kite/%40mission/kite-q123` is parsed as a mission link, `atelier://kite/%40mission/foo.md` is rejected as an invalid mission link instead of a Markdown path, and `atelier://kite/docs/@mission/foo.md` bypasses the URI-unreserved character check for raw `@` in non-first segments. Checking raw segment 0 before decoding and restricting the `"@mission"` literal exception to segment 0 keeps the grammar unambiguous.
