---
schema: atelier.review
schema_version: 3
round: 1
commit: 09e3bb3cc6dbb76722714e64007c9e2c15090ef3
reviewers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3A4341f251-bac8-4581-9803-aaad94c7554e
model: grok-4.6
verdict: changes
created_at: 2026-12-20T01:01:01.592Z
---

## Summary

- **Complexity:** high — a new working-tree Markdown scanner with Linux identity pinning, plus a distinct bearer-proof loopback contract that other Desk routes and the shared Library must not absorb.
- **Value:** high — this is the gap the Library mission closed off on purpose: find a saved local draft by phrase without putting those files on a shared grant.
- **Risk of merging it:** high — a wrong root, a copied Library origin check, or a server that loads the workspace key file would silently expose private notes; a passing trial can still miss that.

The two-item split (bounded reader, then private transport) matches the Library shape and is worth building. I did not read `.atelier/missions/atelier-23pi/reviews/1-uz7u.md` before this verdict.

**What I checked and how:**
- Read the plan at `09e3bb3cc6db`: `mission.md`, `decisions.md`, `atelier-8o79`, and `atelier-dqn4`.
- Cross-checked Desk and Library contracts at that commit: `ts/packages/desk/src/{config,server,library,api}.ts`, `ts/packages/core/src/{library,project-source,markdown}.ts`, and `atelier-936t` `mission.md` / `decisions.md`.
- Built nothing, opened no live notes, and changed no grants.

Four contract gaps would let a faithful implementation miss the Outcome or leak on a normal Desk host. They need settling before the items start.

## Finding 1: Important: Name how Desk loads grants and prove that the server never reads the workspace key file

Recommendation: fix now

`decisions.md` stores the bearer key in the checkout at `.git/atelier-private-reader` and says "Only an explicit private read should ask the workspace file service for that key." `atelier-dqn4` requires "local read proof" and "Absent configuration enables nothing," while client integration is out of scope.

That leaves two opposite implementations, and one of them breaks the Goal:

1. Desk reads `.git/atelier-private-reader` from the requested root, hashes it, and compares it to the grant fingerprint. Then a caller who knows the root path does not need to present a proof. That lets the repository authorize itself, which `decisions.md` forbids, and it fails success criterion 2 ("a missing or wrong proof").
2. The client reads the key file and sends the key. Desk only reads the operator grant file and compares `SHA-256(key)` to the stored fingerprint. That matches "Never derive a credential from a document."

The grant side is equally unset. `ts/packages/desk/src/config.ts` at this commit refuses unknown top-level keys (`TOP`) and requires at least one of `repos`, `roots`, `program_repos`, or `library_sources`. There is no named setting, file format, owner/mode check, or multi-root grammar, even though criterion 1 and `atelier-dqn4` use two independent workspaces. Reusing `library_sources` would mix private roots into the shared Library binding file.

Record in `decisions.md` and `atelier-dqn4`:
- Desk never opens `.git/atelier-private-reader`. The request body carries the key. The server hashes it and compares it to the grant fingerprint.
- The operator setting that points at the grant file (a new Desk config key, not `library_sources`), the file's schema for one or more `canonical root + sha256(key)` entries, and the owner/mode/location rules.
- Canonicalization of the presented root (realpath, no symlink root, worktree `.git` files) so two checkouts cannot collapse into one grant.

## Finding 2: Important: Specify the shared search/open contract, including Origin/Host checks the Library must not supply

Recommendation: fix now

`atelier-8o79` owns the reader. `atelier-dqn4` owns `POST /api/private-notes` and says to implement "request bounds and client types in the decisions." `decisions.md` names fields in prose (relative path, title, excerpt, line, digest) and says "inside the authenticated tunnel" while also "Reject Origin" and "no CORS."

At this commit `/api/library` (`ts/packages/desk/src/library.ts`) is the nearby pattern, and it does the opposite of criterion 2: it may emit CORS for a listed `library_origins` value, including `t3code://app`, and it synthesizes nothing only when Origin is absent. Copying that gate would let a browser origin through. The phrase "authenticated tunnel" is the Library's T3-socket language (`atelier-936t/decisions.md`) and is not a request shape.

Without a shared contract, the items will invent incompatible APIs, and a later Library change can grow a working-tree walk.

Pin in `decisions.md`, `atelier-8o79`, and `atelier-dqn4`:
- A new core module, not `ProjectLibrary` / `library.ts`. Library search/open/backlinks stay Git-tree-only.
- Request and response JSON for `search` and `open` (and the identical public error for unknown, mismatch, revoked, or crossed proof). No `sources` list.
- Digest algorithm (SHA-256 of the saved bytes, not normalized text), query matching (ASCII vs Unicode case fold), and the one-hit-per-file rule (title vs path vs first body line, and which line a path-only hit reports).
- HTTP gate in the Library's *stricter* direction: loopback `boundHost` only (404 on a public listener), loopback Host, reject `Forwarded`/`X-Forwarded-*` and URL selectors, reject any Origin, no CORS headers, no-store, POST JSON body with the key and exact root, never a credential in the URL.

## Finding 3: Important: The isolation trials can pass without two titled workspaces or a blind shared Library

Recommendation: fix now

The Outcome is: the reader finds the current note in the project they already can access, and sharing another project reveals nothing about private searches or hits. Success criterion 1 uses two fictional repositories with identical titles. Criterion 2 forbids project listings and shared queries from discovering private files.

As written, that proof is split so a weaker run still ticks every box:

- `atelier-8o79` covers "a duplicate title" inside one authorized root. Two files named the same in one tree is not two repositories.
- `atelier-dqn4` runs two independent workspaces and crossed proofs, but never says those workspaces share a title, or that a still-granted Library/`/api/repos` search of one tree must omit the other's ignored draft and must omit ignored drafts in a tree that is also a `library_sources` project.

A reader that searches every configured private root, or that extends `ProjectLibrary.search` to the working tree, can pass 8o79's duplicate-title case and dqn4's "bad proof" case while violating the Outcome.

Put the matrix in criterion 1–2 and in both Ready for review lists: two synthetic repositories with the same title and an ignored draft each; a search under root A returns only A's file; sharing B (Desk listing, Library search, public routes) yields no A's path, title, excerpt, digest, grant, or query; ignored drafts stay absent from Git Library search even when that checkout is library-granted. Use fictional bindings on a test loopback Desk.

## Finding 4: Important: Pin which paths are skipped or rejected and the remaining numeric bounds

Recommendation: fix now

`atelier-8o79` must reject "unsafe roots, traversal, linked or moved components, child repositories, sensitive dot paths, hardlinks, special files" and bound "traversal, bytes, time, response size and concurrency," then demonstrate the limits. `decisions.md` only starts with 5,000 files and 16 MiB aggregate, and it says "Skip hidden components, dependencies and nested repositories" without a list.

Those phrases are not checkable, and the wrong default is a leak or a silent miss in normal use:

- Nested Git: a `git init` inside a notes folder would hide the notes the Outcome wants, or scanning it would walk another repository. Say skip nested `.git` (directory or gitfile) and treat that skip as incomplete coverage, not absence.
- Hidden / sensitive: `.md` under `.git`, `.ssh`, `.env*`, and other dot directories vs a visible gitignored `notes/` folder. Name the prefixes and the Markdown extensions (`.md` only, or also `.markdown`).
- Hardlinks and mounts: `nlink > 1`, `st_dev` differing from the root, and symlink/`O_NOFOLLOW` behavior, including a symlink that replaces a directory mid-walk.
- Bounds to copy or lower from `LIBRARY_LIMITS` (`ts/packages/core/src/library.ts`): per-file bytes (`MAX_LINK_BYTES` is 1 MiB), query bytes, result count, excerpt length, depth, wall time, concurrent private-note requests, and response bytes. Coverage reasons must not name skipped files.

## Finding 5: Useful: Document worktree key paths, unsaved buffers, and a private-notes-only Desk config

Recommendation: defer

Three limits the design already implies should be written down so implementers and later clients do not invent a stronger guarantee:

- A linked worktree's `.git` is a gitfile, so `.git/atelier-private-reader` as specified only exists in a normal checkout. Linked worktrees need an explicit out-of-scope line, or a rule that the key lives in `git rev-parse --git-dir`.
- A walk cannot see an unsaved editor buffer (`decisions.md` already says this). Restate it next to "current saved note" in `mission.md` so criterion 1 is not read as live buffer search.
- `parseConfig` today rejects a Desk whose only source would be this new grant file. Say whether a private-notes-only listen is supported (as `library_sources` had to be) or whether an ordinary repo entry must remain.
