---
schema: atelier.item
schema_version: 3
id: atelier-4ik1
title: Let an opted-in loopback Desk answer Library reads without a public index
status: building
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

- [ ] Add optional operator-only `library_sources` and exact
      `library_origins` settings. No source file means no route. Reject
      wildcard and opaque origins. Test that public roots, program sources,
      trust and `read_origins` alone grant nothing. Allow a Desk configured
      only with a caller and `library_sources`.
- [ ] Support strict bounded JSON POST requests at `/api/library` for
      sources, open, follow, search and backlinks. No URL query or caller-supplied
      root, binding file or revision selector. Allow only an expected
      commit guard. For `follow` require the source address, its expected
      commit and raw relative href. Test the same failures as core.
      Include typed request and response contracts, limits,
      sanitized errors and `Cache-Control: no-store` even on refusals.
- [ ] Require an actual loopback listener and accepted Host. Verify
      absent Origin for local tools, exact same origin, allowed cross-origin
      preflight and POST, an unlisted or null origin, conflicting forwarded
      headers, oversized and malformed requests, other methods and a
      network listener. Require a configured loopback Host (localhost,
      127.0.0.1 or [::1]). Refuse Forwarded and X-Forwarded-* headers.
      Accept both exact T3 desktop schemes in the opt-in origin list.
      An absent Origin never gets CORS. Keep existing routes unchanged.
- [ ] Run a real server test on fictional projects. Search for amber,
      open the result, follow a relative measurement link and find the
      referring note in a different project. Assert full-file and exact
      heading backlinks. Move a branch and reject stale open and follow.
      Remove only the citing grant and repeat every operation. The source
      project still works. No count, snippet, path or title from the citing
      project may survive. Reverse the grants and deny the inaccessible
      backlink target. Compare direct denials with unknown keys. Document setup, operating trust,
      revocation, the trial and what a client must discard.
- [ ] Run focused Desk, config, program and core reader tests, typecheck
      and Atelier checks. Keep the standalone Desk working without opt-in.

## Scope

Desk service, contract, tests, example and operating documentation.
No public integration expansion, browser implementation, push service,
live configuration, remote access or client-side cache.
