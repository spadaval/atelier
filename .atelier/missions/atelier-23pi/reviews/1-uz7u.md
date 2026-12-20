---
schema: atelier.review
schema_version: 3
round: 1
commit: 9b62e5d5eafbcd71eb184759d58fb4aea1c94e72
reviewers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3A926aedfd-3bad-4851-994e-41aa90904185
model: null
verdict: changes
created_at: 2026-12-20T01:00:32.995Z
---

## Summary

Reviewed the plan of `atelier-23pi` as recorded at `9b62e5d5eafb` (`mission.md`, `decisions.md`, `atelier-8o79/item.md`, and `atelier-dqn4/item.md`) against the existing `@atelier/core` Library reader, Desk server/config/API code, `ts/packages/delivery/src/lock.ts`, and `.github/workflows/{ci,v-release}.yml`. I did not read the other round-1 reviewer's file before recording this verdict.

- **Complexity:** high — introduces a new Linux pinned-handle filesystem reader (`openat` via FFI), a new two-file proof and grant contract (`POST /api/private-notes`), and new Desk API types that future workspace clients must keep.
- **Value:** high — the outcome directly requires searching and opening private saved drafts (including Git-ignored folders) without exposing working notes through the committed-only shared Library or across projects.
- **Risk of merging it:** high — a TOCTOU gap, grant ambiguity, or existence oracle here leaks private notes, and a Linux-only FFI module in `@atelier/core` can break `darwin-arm64` or `linux-arm64` release binaries.

The two-item split (`atelier-8o79` for the read-only Linux working-tree reader, `atelier-dqn4` for the loopback Desk transport and proof) is well-proportioned to the outcome and does not warrant a `Shrink:` or `Reject:`. Four contract and safety gaps should be settled before coding begins.

## Finding 1: Important: Pin the root handle and post-check contract across the core-to-Desk boundary

Recommendation: fix now

`decisions.md` requires *"Use pinned directory handles on Linux, including for ancestor checks"* and *"Validate both files, owner, permissions, root and proof before a scan or open and again before releasing a result"*, while `atelier-8o79` scopes the core reader to accept *"a caller-selected, already authorized canonical root"* and keep grants out of `atelier-8o79`.

If `atelier-8o79` takes only a `root: string` and opens/closes its own pinned root descriptor internally, then `atelier-dqn4` resolves `root` and `.git/atelier-private-reader` by path in a pre-check, `atelier-8o79` reopens `root` by path for the scan/open, and `atelier-dqn4` resolves it a third time in the post-check. Under root directory replacement (explicitly required to be tested in `atelier-8o79` and `atelier-dqn4`), `atelier-8o79` can pin and read a different directory inode than the one whose `.git/atelier-private-reader` was validated. In addition, the plan does not state two ordering invariants needed to keep denials indistinguishable: (1) the post-check must gate **every** operation outcome before release, including domain refusals (`stale`/`not_found`), so in-flight revocation cannot leak whether a path existed or changed; and (2) authentication must run before any per-root concurrency check or path/query-dependent filesystem check so an unauthenticated caller cannot probe whether a root is granted.

Update `decisions.md` and `atelier-8o79` so the core reader opens and pins the canonical root descriptor once (with ancestor checks) and exposes a caller boundary (such as a pre/post verifier hook receiving the pinned root descriptor and `(dev, ino)` while it remains open, plus reusing the pinned ancestor-checked file opener for the external grant file). Require `atelier-dqn4` to validate `.git/atelier-private-reader` relative to that exact pinned root handle before reading and before releasing any success or domain-refusal response, and to return the uniform unknown-access denial before any root-specific behavior.

## Finding 2: Important: Specify exact exclusions ("dependencies", dot-paths) and which skips mark coverage incomplete

Recommendation: fix now

`decisions.md` states *"Skip hidden components, dependencies and nested repositories"* and *"On truncation or a read error mark the result incomplete"*, while `atelier-8o79` asks to *"Reject ... child repositories, sensitive dot paths"* and *"Return useful partial hits and explicit incomplete coverage without leaking excluded names"*.

Three underspecified points will cause wrong results or broken coverage signals in normal workspaces:

1. **"dependencies" is never defined** (and absent from `atelier-8o79`'s checklist). If an implementer guesses broad names such as `vendor`, `build`, `target`, or `dist`, ordinary private note folders with those names will be silently skipped, violating *"Adding a directory requires no registration"* and *"find the current saved note"*. It is also unspecified whether `open` refuses paths inside skipped dependency directories.
2. **"hidden components" (`decisions.md`) conflicts with "sensitive dot paths" (`atelier-8o79`)**, leaving ambiguous whether all dot-prefixed segments (`.git`, `.obsidian`, `.atelier`, `.env`, etc.) are excluded uniformly or filtered by a heuristic subset.
3. **Routine policy exclusions vs `incomplete: true` are not separated.** Every normal Git checkout contains `.git/` and non-Markdown files. If skipping hidden components or non-Markdown files sets `incomplete: true`, every search in a healthy repository will always report incomplete coverage, destroying the signal of *"Do not equate a partial search with absence"*.

In `decisions.md` and `atelier-8o79`, name the exact dependency directory list (keep it narrow and unambiguous, e.g. `node_modules` only, and state whether `open` enforces the same rule), align `atelier-8o79` on rejecting/skipping all dot-prefixed path components and define the exact Markdown extension rule (e.g. `.md` matching `library.ts`), and partition skips explicitly into expected policy exclusions (dot-prefixed components, non-Markdown files — not `incomplete`) versus omissions that set `incomplete: true` with non-leaking reason codes (limits hit, read/UTF-8 errors, changed entries, symlinks/hardlinks/special files, nested repositories, and any skipped dependency directories).

## Finding 3: Important: Settle the proof-file contract (SHA-256 preimage, key uniqueness, and file permission bounds)

Recommendation: fix now

`decisions.md` states: *"It binds the exact canonical root and the SHA-256 fingerprint of an independent random 32-byte key. Store the lowercase hex key in the corresponding normal checkout's private `.git/atelier-private-reader` file with mode 0600. ... Validate both files, owner, permissions, root and proof ... Treat ambiguous grants, mismatch, changed root or missing proof like unknown access."*

Three details in this external contract are underspecified and affect operator setup, future clients, and cross-project isolation:

1. **SHA-256 preimage and trailing newline:** `SHA-256` of the 32 decoded raw key bytes differs from `SHA-256` of the 64-byte lowercase ASCII hex string, and standard CLI tools (`openssl rand -hex 32 > .git/atelier-private-reader`) append a trailing `\n`. Because all auth failures collapse to an opaque unknown-access denial, leaving the exact preimage and trailing-newline handling unspecified in `decisions.md` invites silent setup/client mismatches.
2. **Key independence across roots is not enforced as an ambiguity check:** If two grant entries bind different roots to the same SHA-256 fingerprint and only duplicate roots are treated as ambiguous, a client holding one workspace's key can pass a crossed proof against the other root.
3. **Owner/permission scope on Linux:** Confirm that ownership (`geteuid()`), regular-file + `nlink === 1`, and no group/other permissions (`(mode & 0o077) === 0`, e.g. `0600`/`0400` on the grant file and `0600` on `.git/atelier-private-reader`) apply to the two files themselves (plus confirming `.git` is a real directory on the same device, explicitly excluding linked worktrees where `.git` is a file) rather than rejecting default Linux user-private-group `0775` parent directories, and require constant-time comparison (`timingSafeEqual`) for proof matching.

Specify the exact SHA-256 preimage (e.g. SHA-256 of the decoded 32 raw bytes, with `.git/atelier-private-reader` accepting 64 lowercase hex chars plus an optional single trailing `\n`), reject duplicate fingerprints as well as duplicate roots as ambiguous grants, pin the exact file/owner/mode/non-hardlink rules (and linked-worktree exclusion), and require constant-time proof comparison in `decisions.md`.

## Finding 4: Important: Keep Linux-only pinned-handle FFI safe for non-Linux and linux-arm64 releases and non-blocking for Desk

Recommendation: fix now

`.github/workflows/v-release.yml` builds and executes `atelier` and `atelier-desk` on `linux-x64`, `linux-arm64`, and `darwin-arm64`, whereas `.github/workflows/ci.yml` tests only `ubuntu-latest` (`linux-x64`). Both binaries import `@atelier/core`. Because `node:fs` has no `openat`/`fstatat`, Linux pinned directory handles in Bun require `bun:ffi` against `libc.so.6`. Neither `decisions.md` nor `atelier-8o79` specifies three constraints needed to keep releases and Desk sound:

1. **Lazy FFI loading and fail-closed non-Linux behavior:** Eager `dlopen("libc.so.6", ...)` at module load will crash `atelier --version` and `atelier-desk --version` on `darwin-arm64`. Invoking the private reader on non-Linux hosts must fail closed rather than falling back to unpinned path reads.
2. **Architecture-safe Linux constants and stat reads:** `O_DIRECTORY`, `O_NOFOLLOW`, and `struct stat` layouts differ between `linux-x64` and `linux-arm64`; hardcoding x64 values or struct offsets breaks `linux-arm64` releases without x64 CI catching it. Deriving open flags from `node:fs` `constants` and reading metadata via `fstatSync(fd)` avoids arch-specific drift.
3. **Async yielding and fail-closed concurrency:** `atelier-desk` serves public routes, `/api/library`, and `/api/private-notes` on one Bun event loop. A synchronous FFI traversal loop would block unrelated Desk routes for the entire scan and prevent the concurrency cap and live in-flight revocation from actually firing during real HTTP requests.

Add to `atelier-8o79` (and `decisions.md`) that `libc.so.6` is loaded lazily (matching `ts/packages/delivery/src/lock.ts`), non-Linux hosts fail closed without breaking unrelated CLI/Desk startup, Linux flags/metadata use `node:fs` `constants` and `fstatSync(fd)` rather than hardcoded x64 values, and scans yield asynchronously between steps with explicit fail-closed rejection when the concurrency cap is exceeded.

## Finding 5: Useful: Define deterministic traversal order, single-hit precedence, and fence-aware H1 extraction

Recommendation: defer

`decisions.md` requires *"Choose a single useful hit per file"* across the relative path, first ATX H1, or a body line, and `atelier-8o79` verifies *"Return useful partial hits"* and *"H1 and filename fallback, a partial path, body text"*. Linux `readdir` order is filesystem-dependent, single-hit precedence when both path/title and body match is unspecified, and a naive line regex for the first ATX H1 can misread `# comment` inside YAML frontmatter or a fenced code block as the note's title.

Specify deterministic sorted directory traversal, explicit single-hit precedence per file (e.g. first ATX H1, then first matching body line, then relative path at line 1), and frontmatter/fence-aware ATX H1 extraction (reusing the Markdown parsing conventions already in `@atelier/core`).
