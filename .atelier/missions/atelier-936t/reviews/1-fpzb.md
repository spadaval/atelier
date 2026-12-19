---
schema: atelier.review
schema_version: 3
round: 1
commit: ba58469ba8f5e27c4dfb3426349ab739c640988b
reviewers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3A88bf3955-303b-43a6-ac36-203c63258857
model: gemini-4-neon
verdict: changes
created_at: 2026-12-19T18:33:28.951Z
---

## Summary

- **Complexity:** high — introduces a new bounded Git tree/blob scan and Markdown link/backlink reader in `@atelier/core`, a new opted-in loopback Desk HTTP contract (`POST /api/library`) with CORS preflight handling, and strict revocation/snapshot invariants across two items.
- **Value:** high — delivers the `atelier-936t` outcome by letting a Library client discover decisions via search, follow supporting links, and traverse incoming backlinks across explicitly shared Git projects without a persistent index or widened public grants.
- **Risk of merging it:** medium — additive and read-only, with fail-closed revocation and loopback-only Desk exposure, though contract or trust-boundary ambiguities between `atelier-aijn` and `atelier-4ik1` could expose private documents through a local proxy or force client-side grammar duplication.

The value justifies the complexity and risk, and the two-item split (`atelier-aijn` then `atelier-4ik1`) is well-scoped without needing `Shrink:` or `Reject:`. I did not read the other round-1 review before recording this verdict. Three `Important` contract and trust-boundary ambiguities should be settled before implementation begins.

**What I checked and how:**
- Audited all four plan files at `ba58469ba8f5e27c4dfb3426349ab739c640988b`: `.atelier/missions/atelier-936t/mission.md`, `.atelier/missions/atelier-936t/decisions.md`, `.atelier/items/atelier-aijn/item.md`, and `.atelier/items/atelier-4ik1/item.md`.
- Cross-checked against the existing resolver, Git helpers, Markdown utilities, Desk configuration, Desk server routing/CORS, and prior mission records at `ba58469ba8f5e27c4dfb3426349ab739c640988b`: `ts/packages/core/src/project-links.ts`, `ts/packages/core/src/git.ts`, `ts/packages/core/src/markdown.ts`, `ts/packages/core/test/project-links.test.ts`, `ts/examples/project-links/*`, `ts/packages/desk/src/config.ts`, `ts/packages/desk/src/server.ts`, `ts/packages/desk/src/programs.ts`, `ts/packages/desk/src/api.ts`, `ts/packages/desk/test/programs.test.ts`, `ts/packages/desk/test/contract.test.ts`, `docs/architecture/desk.md`, and `.atelier/missions/atelier-wrx4/mission.md` (with `1-qgmm.md`).

## Finding 1: Important: Define how a Library client resolves and follows relative Markdown links from an opened document

Recommendation: fix now

`mission.md` requires a Library client to "follow the supporting measurement" and reuse "ordinary relative Markdown links", and `atelier-4ik1` requires a real server test to "open the result, follow a relative measurement link and find the referring note." However, `atelier-aijn` specifies only four operations (`list granted keys`, `open` with an optional expected commit, `search`, and `backlinks`), `atelier-4ik1` mirrors those four operations on `POST /api/library`, and `parseProjectAddress` (`ts/packages/core/src/project-links.ts:21-43`) accepts only full `atelier://<project>/<path>` addresses.

Because the plan does not specify how an HTTP Library client turns a relative Markdown link inside an opened file (inline or reference-style, possibly percent-escaped, with `#heading`, or targeting a leading `@mission` folder that must be encoded as `%40mission`) into an openable `atelier://` address, `atelier-aijn` and `atelier-4ik1` have an unaligned seam: either every client must duplicate `@atelier/core`'s Markdown parser and address-encoding grammar, or `atelier-4ik1` will have to revise `atelier-aijn`'s contract after it lands.

Specify in `decisions.md`, `atelier-aijn`, and `atelier-4ik1` how relative links are followed across the API — for example, returning syntactically resolved outgoing links (from the opened document's own text and `(project, path)`, without touching any target project) in `open`, or letting `open` accept a relative destination against an explicit source address — and verify it in both items.

## Finding 2: Important: Settle backlinks matching between explicit `@mission` links and `.atelier/missions/<id>/mission.md` paths

Recommendation: fix now

`decisions.md` states: "Only an explicit `@mission` link identifies a mission. Verify it with the existing schema and directory check. Never infer item, program or mission semantics from a similar title, YAML key or folder name." Meanwhile, `parseProjectAddress` (`ts/packages/core/src/project-links.ts:34-36`) maps `atelier://kite/@mission/kite-q123` to the exact same `path` (`.atelier/missions/kite-q123/mission.md`) as `atelier://kite/.atelier/missions/kite-q123/mission.md`.

The plan does not specify how `backlinks` matches across those two address forms, creating two opposite failure modes in normal use:
1. Matching solely on `(project, path)` would let a plain-path `backlinks` query return `@mission` links without mission verification, and would let an `@mission` query match plain relative `.md` links (including `#heading` fragments that `@mission` links forbid).
2. Treating `@mission/<id>` and `.atelier/missions/<id>/mission.md` as strictly disjoint means a reader who finds `.atelier/missions/kite-q123/mission.md` via `search` (which returns a plain Markdown path address) and queries its backlinks will miss every cross-project `atelier://kite/@mission/kite-q123` link, while querying `atelier://kite/@mission/kite-q123` will miss intra-repo relative links such as `../atelier-wrx4/mission.md#result` (the convention used in `mission.md` itself).

Record the exact matching rule in `decisions.md` and add explicit test cases in `atelier-aijn` for querying backlinks on both `atelier://<project>/@mission/<id>` and `atelier://<project>/.atelier/missions/<id>/mission.md` when incoming links use explicit `@mission` addresses and relative `.md` paths.

## Finding 3: Important: Reconcile `/api/library`'s `Host`, forwarded-header, and desktop `library_origins` rules with Desk's existing code

Recommendation: fix now

Two contradictions between `decisions.md`, `atelier-4ik1`, and existing Desk code leave `/api/library`'s trust boundary underspecified:

1. **Loopback Host and proxy headers:** `decisions.md` instructs reusing `/api/programs`'s listener and host checks (`ts/packages/desk/src/server.ts:333-342`), which accept any hostname in `config.hosts` (including non-loopback tailnet/public names on a multi-listener Desk) and ignore `X-Forwarded-*` headers on `127.0.0.1` (`ts/packages/desk/test/programs.test.ts:28-44`). Meanwhile, `atelier-4ik1` requires verifying "conflicting forwarded headers" without stating the policy. On a host running a local reverse proxy (Caddy/nginx/Tailscale Serve) forwarding to `127.0.0.1`, `boundHost` is still `"127.0.0.1"`; if `/api/library` merely ignores forwarded headers and accepts non-loopback `Host` names, proxied remote traffic can reach `/api/library`.
2. **Desktop origins vs. opaque origins:** `decisions.md` states `library_origins` "may opt in a desktop or development frontend on loopback," while `atelier-4ik1` says "Reject wildcard and opaque origins." In `ts/packages/desk/src/config.ts:141-147`, `t3code://app` and `t3code-dev://app` are explicitly special-cased because `URL.parse(origin)?.origin` serializes them as `"null"` (opaque), and `server.ts:344-348` further synthesizes `t3code://app` when Nightly strips `Origin` on `GET` integration reads. Rejecting all opaque origins would block `t3code://app` and `t3code-dev://app`, while copying `read_origins`'s missing-`Origin` fallback would conflict with `atelier-4ik1`'s absent-`Origin` local-tool check.

State explicitly in `decisions.md` and `atelier-4ik1`: (a) whether `/api/library` rejects any `Forwarded`/`X-Forwarded-*` header (and whether `Host` must be a loopback host on `/api/library`), and (b) the exact allowed grammar for `library_origins` (explicitly naming whether `t3code://app` / `t3code-dev://app` are permitted and confirming that missing `Origin` never emits `Access-Control-Allow-Origin`).

## Finding 4: Useful: Specify reference-link hit lines, path-match lines, and budget isolation on mid-scan revocation

Recommendation: defer

Three edge cases in `atelier-aijn` will otherwise be decided ad hoc during implementation:
- For Markdown reference links (`[Radio][r]` on line 5, `[r]: ...` on line 40), clarify that backlink hits report the citation site line and excerpt (and ignore unreferenced link definitions), rather than the definition line.
- For `search literal text or paths`, clarify the reported `line` and `excerpt` when only the path matches, and whether literal text search is case-insensitive.
- For mid-scan revocation ("Recheck bindings after a scan" and "No denied source contributes names, counts, coverage, excerpts or hits"), note that dropping a revoked source after scanning must not let that source leave `incomplete: true` or exhaust global `results`/byte budgets for still-authorized sources.

## Finding 5: Useful: Decide whether a `library_sources`-only Desk configuration is allowed without public repositories

Recommendation: defer

`ts/packages/desk/src/config.ts:138` currently rejects any configuration with empty `repos`, `roots`, and `program_repos` (`names no repository and no root`). If an operator wants an isolated local Library Desk using only `library_sources` without exposing repositories on ordinary Desk routes or program summaries, `config.ts` must allow `library_sources` on its own (matching how `program_repos` was added). Clarify in `atelier-4ik1` whether a `library_sources`-only config is supported and tested.
