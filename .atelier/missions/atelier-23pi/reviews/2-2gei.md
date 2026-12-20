---
schema: atelier.review
schema_version: 3
round: 2
commit: c74a300b26e9e19cb9f38e978fe2910e8bc4acf7
reviewers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3A00c8292d-639c-4054-9fce-e47ca3f0aa9c
model: null
verdict: approve
created_at: 2026-12-20T01:11:00.477Z
---

## Summary

Reviewed the revised plan of `atelier-23pi` as recorded at `c74a300b26e9` (`mission.md`, `decisions.md`, `atelier-8o79/item.md`, and `atelier-dqn4/item.md`), cross-checked against round-1 reviews (`1-uz7u.md`, `1-wi6b.md`) and current Desk/Core/release files (`ts/packages/desk/src/{config,library,server,api}.ts`, `ts/packages/core/src/{library,project-source}.ts`, `ts/packages/delivery/src/lock.ts`, `desk/src/api/Library.ts`, and `.github/workflows/v-release.yml`). I did not read any other round-2 review file before recording this verdict. No builds, live workspaces, grants, or pushes were touched.

All eight round-1 `fix now` findings are addressed at their root cause in `decisions.md`, `mission.md`, `atelier-8o79`, and `atelier-dqn4`: the single pinned root handle and pre/post callback contract, strict grant-file and metadata-only key proof without reading key bytes, exact wire/error/HTTP-gate contract (rejecting all `Origin` and forwarded headers), two same-title workspace and blind-Library isolation matrix, explicit exclusions and numeric bounds table, and non-FFI Linux `/proc/self/fd/N` handle/mount design keeping non-Linux builds and Desk responsiveness intact. No remaining `fix now` blockers; one minor `Useful` (`defer`) note on the `vendor` directory exclusion.

## Finding 1: Important: Pin the root handle and post-check contract across the core-to-Desk boundary
Recommendation: fix now
Was: 1-uz7u.1
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: fixed

`decisions.md` ("Pinning and release"), `atelier-8o79`, and `atelier-dqn4` now specify authenticating against the external grant before touching a requested root or revealing availability, holding one verified root handle across pre-check, operation, and post-check, and re-verifying the grant, its identity, key metadata, and root identity/ancestors before releasing any result or refusal, with a lost grant overriding domain errors.

## Finding 2: Important: Specify exact exclusions ("dependencies", dot-paths) and which skips mark coverage incomplete
Recommendation: fix now
Was: 1-uz7u.2
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: fixed

`decisions.md` ("Which hits count?") now names the exact exclusions (dot names, `node_modules`, `vendor`, subtrees with `.git`), specifies `.md` (ASCII case-insensitive), applies the same eligibility rules on `open`, and separates policy exclusions and ordinary unrelated files (`incomplete: false`) from omissions that mark `incomplete: true`.

## Finding 3: Important: Settle the proof-file contract (SHA-256 preimage, key uniqueness, and file permission bounds)
Recommendation: fix now
Was: 1-uz7u.3
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: fixed

`decisions.md` ("Reader and wire contract") now specifies 64 lowercase hex digits with at most one final LF in the key file, SHA-256 over the 32 decoded bytes, constant-time digest comparison, full-file rejection on duplicate roots or fingerprints, single-link euid-owned `0600` key and `0600`/`0400` grant (`0775` trusted parent allowed), real same-mount `.git` directory, and linked worktrees out of scope.

## Finding 4: Important: Keep Linux-only pinned-handle FFI safe for non-Linux and linux-arm64 releases and non-blocking for Desk
Recommendation: fix now
Was: 1-uz7u.4
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: fixed

`decisions.md` ("Pinning and release") and `atelier-8o79` now prefer `node:fs` descriptors, constants, and `fstat` via `/proc/self/fd/N` with no eager native imports, fail closed where Linux handle/mount checks are unavailable while preserving Desk on macOS/unconfigured hosts, require single-slot fail-closed concurrency, and require yielding during large scans.

## Finding 5: Important: Name how Desk loads grants and prove that the server never reads the workspace key file
Recommendation: fix now
Was: 1-wi6b.1
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: fixed

`decisions.md` ("Reader and wire contract") and `atelier-dqn4` now define `private_notes_file` (including private-only Desk), the exact `version: 1` grant schema and canonical non-overlapping root rules, and explicitly require that Desk never reads `.git/atelier-private-reader`, inspecting only its metadata relative to the held root.

## Finding 6: Important: Specify the shared search/open contract, including Origin/Host checks the Library must not supply
Recommendation: fix now
Was: 1-wi6b.2
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: fixed

`decisions.md` now specifies a separate `private-notes` module leaving `ProjectLibrary` untouched, exact JSON request/response and error envelopes, strict loopback-only HTTP gating rejecting all `Origin` and forwarded headers with no CORS/caching/URL selectors, exact-byte SHA-256 digests, Unicode lowercase matching, and deterministic single-hit precedence.

## Finding 7: Important: The isolation trials can pass without two titled workspaces or a blind shared Library
Recommendation: fix now
Was: 1-wi6b.3
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: fixed

`mission.md` success criteria 1–2 and `atelier-dqn4` now require searching and opening two same-title repositories with distinct words and keys, testing crossed keys/paths, and verifying a committed control opens while Desk listings, shared Library operations, and ordinary Git search omit ignored drafts.

## Finding 8: Important: Pin which paths are skipped or rejected and the remaining numeric bounds
Recommendation: fix now
Was: 1-wi6b.4
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: fixed

`decisions.md` ("Which hits count?") now specifies the full exclusions, symlink/hardlink/same-device bind-mount/special-file rejections, and the complete table of numeric bounds including pre-sort memory bounding on wide directories.

## Finding 9: Useful: Reconsider silent `vendor` exclusion in private note workspaces
Recommendation: defer

`decisions.md` ("Which hits count?") excludes `vendor` at any depth with `incomplete: false` and applies the same rule on `open`. Unlike `node_modules`, `vendor` is a plausible folder name in a private notes workspace (e.g. vendor notes or contracts), so silently omitting it without marking coverage incomplete can surprise a reader. Because the exclusion is explicit and documented, this does not block starting implementation; consider narrowing the dependency exclusion to `node_modules` only (or noting `vendor` prominently in the owner docs).
