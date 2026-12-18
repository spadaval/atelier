---
schema: atelier.review
schema_version: 3
round: 1
commit: a0b1cb334a929f88973f4ccdb90ecc4085a8d88d
reviewers:
- thread:delegated-task:command%3Amcp%3Acc5e3621-d136-4abe-bc79-5b896ec7591a%3Adelegate-task%3A32b87fb6-c056-4e48-8039-ec7471bcd1be
model: gemini-4-neon
verdict: approve
created_at: 2026-12-18T03:13:45.821Z
---

## Summary

- **Complexity:** medium — adds a pure committed-snapshot workflow reader (`readRecordView`), a loopback-gated Desk route with its own `[[program_repos]]` configuration, and shared API types (`ProgramReposResponse`, `ProgramsResponse`, `RepoSummary.slug`).
- **Value:** high — directly enables returning sessions and local integrations to discover and resume published programs (including workflow-only checkouts) without executing project code.
- **Risk of merging it:** low — fails closed on non-loopback listeners, omits CORS grants, bounds Git blob reads, validates schemas and cross-item invariants with the built-in `programWorkflows`, and isolates `program_repos` from ordinary Desk routes and fetches.

The value clearly justifies the complexity and risk, and the change stays tightly within scope.

**What I checked and how:**
- Audited the full diff (`master...a0b1cb334a929f88973f4ccdb90ecc4085a8d88d`) against every `Goal`, `Ready for review`, and `Scope` requirement, plus `docs/architecture/desk.md`, `ts/README.md`, `ts/packages/workflows/README.md`, and `ts/packages/workflows/src/program.ts`.
- Verified `atelier check`, `cd ts && bun run typecheck`, `cd ts && bun run build`, and 179 tests across `packages/core/test/git.test.ts`, `packages/workflows/`, `packages/desk/` (including `contract.test.ts`), and `packages/cli/test/dogfood.test.ts`; also ran `cd desk && pnpm typecheck` and `cd desk && pnpm test` (84 tests). All passed.
- Reproduced the live binary claim with `ts/dist/atelier-desk` serving one ordinary repo and one workflow-only `[[program_repos]]` checkout on `127.0.0.1` and `127.0.0.2`: `127.0.0.1` returned 200 (with `cache-control: no-store` and no `access-control-allow-origin` even with `Origin: t3code://app`) for discovery, enabled detail, and unpublished (`enabled: false`) detail; `127.0.0.2` returned 404 even with `Host: localhost`; `/api/repos` returned `slug` on both listeners without listing the workflow-only checkout, and `/api/roadmap` returned 404 for it.
- Verified YAML alias rejection (`maxAliasCount: 0` fails on a single alias) and tested edge cases in `records()`, `readRecordView()`, and `summary()`.

## Finding 1: Useful: readRecordView silently skips records with a blank type string

Recommendation: defer
Dropped by mcp:launch:e9fd244112c42dcde85e76e38a0073026a3389a12d8f90eb1edace5496b91051: Fixed before merge in b3d3c68f3fee. The program route regression test verifies that a whitespace-only type makes the result incomplete.

In `ts/packages/workflows/src/store.ts` (`readRecordView`, lines 498–500):

```ts
const parsed = parseRecordText(text, ITEM_FILE, 0)
const type = parsed.ok ? parsed.record.type : parsed.partial.type
if (type && !Object.hasOwn(workflows, type)) continue
```

`parseRecordText` preserves any string `parsed.type` in `partial.type` even when it fails validation for being whitespace-only (`"type" must be a non-blank string`). Because a whitespace-only string like `"   "` is truthy and not an own property of `workflows`, `readRecordView` treats a malformed record with `type: "   "` as an unrelated workflow type and skips it without setting `incomplete = true`. Reproduced with `readRecordView(programWorkflows, new Map([["bad-blank", 'type: "   "\n']]), "human")`, which returns `incomplete: false`.

Checking `if (type?.trim() && !Object.hasOwn(workflows, type)) continue` would classify blank-type records as unidentifiable and mark the view incomplete while still skipping valid non-program workflow types.
