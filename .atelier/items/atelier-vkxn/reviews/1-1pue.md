---
schema: atelier.review
schema_version: 3
round: 1
commit: 14f18db86fd1cf6b5545509f486029dceec94aa9
reviewers:
- thread:delegated-task:command%3Amcp%3Abaef8cdb-59fe-46c2-bc48-0cb93133edf8%3Adelegate-task%3Af350863f-3776-4cae-9054-1fbc9340b9cd
model: gemini-4-neon
verdict: approve
created_at: 2026-12-31T12:21:48.148Z
---

## Summary

- **Complexity:** medium, because it adds a new read-only projection and string scrub in `@atelier/core`, a new CLI command with a JSON schema contract, and offline-read options in `git.ts` and `repository.ts`, with no new state or writes.
- **Value:** high, because it is the walking skeleton of mission `atelier-94jg` and delivers the bounded, scrubbed snapshot that downstream readers and `atelier-u50w` depend on.
- **Risk of merging it:** low, because `atelier snapshot` writes nothing, existing callers of `Git` and `openRepository` keep their default behavior, and nothing leaves the host until `atelier-u50w` sends it.

Checked the full diff `origin/master...14f18db86fd1` (19 files) against `.atelier/items/atelier-vkxn/item.md`, `.atelier/missions/atelier-94jg/mission.md`, and section 3 of `.atelier/missions/atelier-94jg/decisions.md`. Verified all four `Ready for review` items and checked for unnecessary complexity, shims, or speculative guards (none found to remove).

Ran from `ts/`:
- `bun install --frozen-lockfile` and `bun run typecheck`: clean.
- `bun test` (one file at a time, each whole): `packages/core/test/scrub.test.ts` (6 pass), `packages/cli/test/snapshot.test.ts` (10 pass), `packages/cli/test/public-files.test.ts` (3 pass), `packages/cli/test/dogfood.test.ts` (7 pass), `packages/cli/test/forms.test.ts` (13 pass), `packages/cli/test/cli.test.ts` (11 pass), `packages/cli/test/guidance.test.ts` (6 pass), `packages/core/test/reader.test.ts` (39 pass), `packages/core/test/base.test.ts` (30 pass), and `packages/core/test/project.test.ts` (43 pass).
- Ran `ATELIER_TRUST_EXTENSIONS=1 bun packages/cli/src/entry.ts snapshot --repo ..` (5,348 bytes; `view: "branches"`, `atelier-vkxn` in `in_review` round 1, `atelier-94jg` `in_progress`, zero `private-details.ts` matches) and with `--at master` (5,103 bytes; `view: "base"`, `in_review` empty, `atelier-94jg` `open`, zero `private-details.ts` matches).
- Verified `atelier check` on the checkout (every record reads; `atelier.ts` valid with 2 components), verified `finished_at` of the top three finished missions against `git log --first-parent`, checked all 457 items, 32 missions, and 647 unique non-human thread IDs in this repository through `outwardText`/`scrub`, and verified root-commit finish times in a scratch fixture.

Not checked: `bun run build` and the compiled executable, the full `bun test` suite, `ts/packages/cli/test/controls.ts` (which edits source), and repositories other than this one and scratch fixtures.

## Finding 1: Useful: Scrub username before bracketed IPv6 tailnet addresses

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A64af0de9-e701-4217-95e6-a0a585d1b260%3Adelegate-task%3A2387a9ac-a2ca-4596-8a06-55e9db3e7166: Fixed before the merge, in f98f5f8e2: the user in front of a bracketed tailnet IPv6 address is removed, and a test covers it.

In `ts/packages/core/src/scrub.ts`, `USER_AT` matches `(?=\[(?:host|address)\])`, which strips `user@` before a tailnet DNS name or IPv4 address. When `TAILNET_V6` replaces a bracketed IPv6 address in a URL (`ssh://user@[<tailnet-ipv6>]:22/repo`), the result is `ssh://user@[[address]]:22/repo`, so the leading `[` keeps `USER_AT` from stripping `user@`. Allowing an optional `[` in the lookahead fixes bracketed IPv6 URLs without changing other cases.

## Finding 2: Useful: Read finish-time blobs only for finished missions

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A64af0de9-e701-4217-95e6-a0a585d1b260%3Adelegate-task%3A2387a9ac-a2ca-4596-8a06-55e9db3e7166: Fixed before the merge, in f98f5f8e2: finishes() reads only finished missions' blobs, and the partial-clone test covers it.

In `ts/packages/core/src/snapshot.ts`, `finishes()` collects every historical `mission.md` blob across all `view.missions` (including open and proposed missions whose finish times are never read) into one `git.readBlobs` batch with `Effect.orElseSucceed(() => [])`. In a partial clone, a single missing older `mission.md` blob on an unrelated open mission fails the whole batch and causes every finished mission to fall back to its newest commit timestamp instead of when it finished, and in full clones it reads and parses YAML for blobs that are discarded. Filtering `runs` to finished missions avoids both.
