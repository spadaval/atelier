---
schema: atelier.review
schema_version: 3
round: 1
commit: ea09df5fc733612ba45ea25e992dbabe508944fd
reviewers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3A23525738-dde2-4289-b90b-f46136b55295
model: null
verdict: approve
created_at: 2026-12-19T19:37:14.147Z
---

## Summary

- **Complexity:** medium — adds an opted-in loopback HTTP transport (`POST /api/library`), `serveDesk` socket-identity wrapper, config parsing, independent client contract types, tests, a real-server trial and operating documentation, while reusing core `ProjectLibrary` unchanged.
- **Value:** high — delivers local Library reads (sources, search, guarded open, relative follow, backlinks) without exposing private projects in the public Desk index or expanding existing API origins.
- **Risk of merging it:** low — gated off by default unless `library_sources` is configured, bound to actual loopback listeners (`127.0.0.1` / `::1`) with strict Host, Origin, forwarded-header and 32 KiB streaming body checks, and verified with contract and revocation tests.

The value justifies the change; the scope matches the goal and Done-when criteria without excess surface area.

Checked `git diff master...ea09df5fc733612ba45ea25e992dbabe508944fd` and the full changed files (`ts/packages/desk/src/library.ts`, `ts/packages/desk/src/config.ts`, `ts/packages/desk/src/server.ts`, `ts/packages/desk/src/main.ts`, `ts/packages/desk/src/api.ts`, `desk/src/api/Library.ts`, tests, `ts/examples/library/desk.ts` and docs) against `ts/packages/core/src/library.ts` and `project-source.ts`:

- Verified `library_sources` and exact `library_origins` isolation from `repos`, `roots`, `program_repos`, project trust and `read_origins`, plus Library-only Desk configuration.
- Verified `POST /api/library` enforces exact operation shapes, 32 KiB streaming UTF-8 JSON limit, `application/json`, no URL selectors, `Cache-Control: no-store` on successes and refusals, sanitized errors, and 13/13 contract alignment with core failure kinds and response types.
- Reproduced the real-server trial (`bun examples/library/desk.ts`: 50 requests, 484 ms, 0 public repos, delete/`read:false`/reversed-grant revocation passed), ran all 91 focused tests across Desk, config, programs, contract, core Library/project-links and CLI dogfooding, ran `bun run typecheck` (`ts/`), `pnpm typecheck` (`desk/`), `atelier check` and `git diff --check`.
- Probed raw TCP and IPv6 edge cases against `serveDesk` (absolute-form request target, invalid Host port, mixed-case `X-Forwarded-*`, empty `?` query, IPv6 `[::1]` same-origin, and wildcard `::` refusal).

Not checked: live systemd Desk configuration, browser/T3 Code runtime integration, or full binary builds (out of scope).

No findings.
