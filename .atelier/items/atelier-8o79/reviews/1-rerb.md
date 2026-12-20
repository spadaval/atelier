---
schema: atelier.review
schema_version: 3
round: 1
commit: e3f4d1cec027d69a43b5b4133a169cd16b65a1e2
reviewers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3Ac5d958f9-6bc5-4d10-8285-14e756f5a826
model: null
verdict: conditional
created_at: 2026-12-20T01:32:30.000Z
---

## Summary

Reviewed `master...e3f4d1cec027d69a43b5b4133a169cd16b65a1e2` against `atelier-8o79/item.md`, the approved `atelier-23pi` plan (`mission.md`, `decisions.md`), `atelier-dqn4/item.md`, `AGENTS.md`, and `ts/atelier-component.toml`. Audited `ts/packages/core/src/private-notes-fs.ts`, `ts/packages/core/src/private-notes.ts`, `ts/packages/core/src/index.ts`, `ts/packages/core/test/private-notes.test.ts`, `ts/examples/private-notes/run.ts`, `ts/README.md`, and `docs/design.md`.

Verified locally on Linux x64 / Bun 1.5.0 using only synthetic temporary fixtures (no personal files, services, network requests, previews, or heavy builds):

- `bun test packages/core/test/private-notes.test.ts`: 21 pass, 0 fail (301 assertions).
- `bun test packages/core/test/`: 223 pass, 0 fail (1,628 assertions).
- `bun test packages/cli/test/dogfood.test.ts`: 6 pass, 0 fail (110 assertions).
- `bun run typecheck`: pass.
- `bun examples/private-notes/run.ts`: pass (1,201 files, 6,291,636 bytes in 477 ms, 411 timer ticks; 100-file and 128-entry bounded runs reported `incomplete: true`; 0 folder registrations).
- `atelier check` and `git diff --check master...e3f4d1cec027d69a43b5b4133a169cd16b65a1e2`: pass.
- Additional synthetic probes exercising unreadable `.md` files, unreadable `.hidden` directories, wide directories after earlier hits, non-divisor `totalBytes` limits, and lowered `pathBytes` constructor overrides.

Limitations of this review: no real Linux bind mounts were exercised (host denies unprivileged user mount namespaces; mount-ID behavior was reviewed by code inspection and synthetic `fdinfo` tests), and neither Linux ARM64 nor macOS runtime execution was verified directly.

- **Complexity:** high — adds a new Linux descriptor-pinning filesystem layer (`private-notes-fs.ts`) and bounded search/open contract (`private-notes.ts`) that downstream transport (`atelier-dqn4`) relies on.
- **Value:** high — the `atelier-23pi` mission outcome directly depends on bounded, race-checked, Git-independent saved-Markdown search and guarded open.
- **Risk of merging it:** medium — opt-in `@atelier/core` library not yet wired to Desk/HTTP or shared `ProjectLibrary`, so current blast radius is contained, while pinning or bound defects would matter once `atelier-dqn4` integrates it.

Overall the pinning, ancestor/mount-ID checks, metadata-only key inspection, callback ordering, post-check override, race detection, exclusions-vs-omissions split, descriptor cleanup, and documentation are tight and well-scoped (no `Shrink:` or `Reject:`). One `fix now` issue should be addressed before landing: `scan()` does not stop when the `totalBytes` budget is exhausted on non-exact remainders.

## Finding 1: Important: Stop scanning when an eligible file exceeds remaining totalBytes budget

Recommendation: fix now

In `ts/packages/core/src/private-notes.ts` (`scan`, lines 204–219), `file.read()` receives `Math.min(limits.fileBytes, limits.totalBytes - value.bytes)`. When an eligible file (`<= limits.fileBytes`) does not fit in the remaining `limits.totalBytes - value.bytes`, `file.read()` throws `denied()`, the `catch` on line 219 marks `value.incomplete = true`, and the loop continues without calling `stop()`.

Reproduced with a synthetic tree of twenty 10-byte `.md` files (`00.md`..`19.md`) plus a final 3-byte file (`99.md`) under `{ totalBytes: 25 }`: after reading `00.md` and `01.md` (20 bytes, 5 bytes remaining), the scan did not stop at `02.md`. It kept opening and rejecting `02.md`..`19.md` and then read and returned `99.md` (`{ files: 3, bytes: 23, incomplete: true, hits: ["99.md"] }`).

In normal use, a corpus exceeding 16 MiB almost never sums to an exact multiple of 16,777,216 bytes, so once `totalBytes - value.bytes` drops below typical file sizes, the scan fails to stop at the total-byte bound (`decisions.md`: *"Stop at bounds"*), continues walking and opening/fstatting/`fdinfo`-checking remaining files up to `limits.files`/`limits.entries`/`limits.milliseconds`, and can return out-of-order hits from later tiny files past skipped files. The existing test in `ts/packages/core/test/private-notes.test.ts:206` (`{ totalBytes: 16 }` over 8-byte files) hit an exact multiple (`2 * 8 = 16`), masking this case.

Separate the per-file size check from the remaining total-byte budget check: if `file.metadata.size > BigInt(limits.fileBytes)` (oversized single file), skip that file with `value.incomplete = true` and continue; if `file.metadata.size > BigInt(limits.totalBytes - value.bytes)`, call `stop()` and break out of the walk so traversal stops deterministically at the total-byte bound. Add a non-exact `totalBytes` test case (e.g., `totalBytes: 20` with 8-byte files and a smaller trailing file) proving the walk stops at the first file that would exceed `totalBytes`.

## Finding 2: Useful: Apply lowered pathBytes constructor override to root paths

Recommendation: defer
Dropped by mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2: Already fixed in 914be6024. A lower pathBytes limit now applies to the root as well as relative paths.

`ts/README.md` states that `PRIVATE_NOTES_LIMITS` caps root and relative paths at 1,024 UTF-8 bytes and that constructor overrides may lower bounds. With default limits, `PrivateRoot.pin()` enforces the 1,024-byte ceiling via `absolute()` (`ts/packages/core/src/private-notes-fs.ts:24`), so production behavior matches `decisions.md`. However, `PrivateNotesReader.run()` (`ts/packages/core/src/private-notes.ts:131`) does not check `privateBytes(path) > this.limits.pathBytes`, so a caller constructing `new PrivateNotesReader({ pathBytes: N })` with `N < 1024` still accepts roots longer than `N` bytes (reproduced with `pathBytes: 5` on a 37-byte synthetic root). Checking `privateBytes(path) > this.limits.pathBytes` before `PrivateRoot.pin(path)` would align constructor overrides with the documentation.
