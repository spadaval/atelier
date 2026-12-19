---
schema: atelier.item
schema_version: 3
id: atelier-4ik1
title: Let an opted-in loopback Desk answer Library reads without a public index
status: in_review
mission: atelier-936t
labels: []
priority: medium
blocked_by:
- atelier-aijn
implementers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3A680c6719-bcda-4881-98e0-548f026c4bc8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-19T18:29:22.146Z
---

## Goal

A local Library can find and open cited decisions without publishing
a project or giving existing public API clients any new document access.

## Ready for review

- [x] Add optional operator-only `library_sources` and exact
      `library_origins` settings. No source file means no route. Reject
      wildcard and opaque origins. Test that public roots, program sources,
      trust and `read_origins` alone grant nothing. Allow a Desk configured
      only with a caller and `library_sources`.
- [x] Support strict bounded JSON POST requests at `/api/library` for
      sources, open, follow, search and backlinks. No URL query or caller-supplied
      root, binding file or revision selector. Allow only an expected
      commit guard. For `follow` require the source address, its expected
      commit and raw relative href. Test the same failures as core.
      Include typed request and response contracts, limits,
      sanitized errors and `Cache-Control: no-store` even on refusals.
- [x] Require an actual loopback listener and accepted Host. Verify
      absent Origin for local tools, exact same origin, allowed cross-origin
      preflight and POST, an unlisted or null origin, conflicting forwarded
      headers, oversized and malformed requests, other methods and a
      network listener. Require a configured loopback Host (localhost,
      127.0.0.1 or [::1]). Refuse Forwarded and X-Forwarded-* headers.
      Accept both exact T3 desktop schemes in the opt-in origin list.
      An absent Origin never gets CORS. Keep existing routes unchanged.
- [x] Run a real server test on fictional projects. Search for amber,
      open the result, follow a relative measurement link and find the
      referring note in a different project. Assert full-file and exact
      heading backlinks. Move a branch and reject stale open and follow.
      Remove only the citing grant and repeat every operation. The source
      project still works. No count, snippet, path or title from the citing
      project may survive. Reverse the grants and deny the inaccessible
      backlink target. Compare direct denials with unknown keys. Document setup, operating trust,
      revocation, the trial and what a client must discard.
- [x] Run focused Desk, config, program and core reader tests, typecheck
      and Atelier checks. Keep the standalone Desk working without opt-in.

## Scope

Desk service, contract, tests, example and operating documentation.
No public integration expansion, browser implementation, push service,
live configuration, remote access or client-side cache.


## Report

A Library-only Desk can now discover and open decisions without adding any
project to the public index. Optional `library_sources` and exact
`library_origins` settings opt into `POST /api/library`; public roots,
program sources, trust and `read_origins` grant no document access.
The adapter calls the existing `ProjectLibrary` for sources, search, open,
relative follow and backlinks. It adds no core reader or source discovery.

The production `serveDesk` listener supplies Bun's actual bound hostname.
The gate requires loopback plus a configured local Host, checks that the
request URL agrees with that Host, refuses all forwarded headers and
handles exact same-origin and explicitly allowed cross-origin POST and
preflight. Missing Origin gets no CORS fallback. Requests use bounded
32 KiB UTF-8 JSON with exact operation shapes, expected-commit guards only,
fixed errors and no-store on successes and refusals. Existing Desk routes
retain their origin policies. Invalid Host ports now reach a sanitized
Library refusal instead of failing during URL parsing.

`desk/src/api/Library.ts` declares independent client contracts. The
contract test typechecks actual response literals, including domain and
transport refusals. The architecture reference, product reference, design
record and TypeScript README document setup, local process trust, limits,
revocation and the data clients must discard. Existing component watch
patterns already include the API files; the component routing tests pass.

Evidence:

- `bun examples/library/desk.ts` created only fictional temporary projects
  and a real ephemeral loopback server. Its 50 Library HTTP reads found
  2 amber hits, 4 whole-file backlinks and 2 exact-heading backlinks. It
  opened the decision, followed the 42-minute measurement, added a folder
  without changing grants and refused stale open and follow guards.
- The trial deleted only the citing grant and repeated with `read:false`.
  Every operation was repeated. Its title, paths, snippets, commit, hits
  and coverage disappeared while the source still opened and followed.
  Reversing the grants denied the inaccessible backlink target. Withdrawn
  and unknown direct reads denied equally. The public index stayed empty.
  One standalone local run took 520 ms for the HTTP portion. Setup needs
  two source entries and zero folder registrations; this is not a latency
  guarantee.
- Focused checks from `ts/`: `bun test packages/desk/test/desk.test.ts
  packages/desk/test/config.test.ts packages/desk/test/programs.test.ts
  packages/desk/test/library.test.ts packages/desk/test/contract.test.ts
  packages/core/test/library.test.ts packages/core/test/project-links.test.ts
  packages/cli/test/dogfood.test.ts`. All 91 tests passed. HTTP cases include
  real IPv4 and IPv6 listeners, a real wildcard network listener, origins,
  forwarded headers, malformed and oversized streaming requests, core
  failures, mid-read revocation and sanitized unexpected errors.
- `bun run typecheck` from `ts/`, `pnpm typecheck` from `desk/`,
  `atelier check`, and `git diff --check` passed.

Limitations: no browser, client cache, push invalidation, live configuration,
remote service, deployment or heavy build was exercised. Local processes
can use the grants; caller and Origin are not user authentication. A grant
cannot retract bytes already delivered, so clients must discard old data
when grants change. The two separate core review findings remain with the
mission lead. No core implementation was changed here. The pre-existing
untracked `target/` remains untouched.

Ready for an independent reviewer in a fresh thread:
`atelier review atelier-4ik1`. This implementation stops at submit and does
not start another delegate or merge.
