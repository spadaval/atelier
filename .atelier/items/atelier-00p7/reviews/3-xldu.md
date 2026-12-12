---
schema: atelier.review
schema_version: 3
round: 3
commit: cd228dab8e854c6c9a3fcb810805b835e422986b
reviewers:
- thread:delegated-task:command%3Amcp%3A42275a50-480b-4fd7-ae08-165c775fd0b6%3Adelegate-task%3A9a889949-eff7-40e1-8296-2cd468450acc
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T11:19:15.337171549Z
---

## Summary

Checked the two carried findings and the listed paths between `efdbbdd16b7d4efa0d49f72f8f57f4b6a4ef7e28` and `cd228dab8e854c6c9a3fcb810805b835e422986b`, including fix `c193b8e6b814f84aec8619ff9a64e098f358c618`, both callers of `inTheWay`, the new tests and README/Report claims, and the merge integration brought in from master. The checklist did not change. Both carried reproductions are fixed. The replacement guard has a separate directory-entry hole that overwrites ignored files in both merge paths.

From `ts/`, `bun run typecheck` passes and `bun test` gives 408 pass, 3 skip, 0 fail. The three skipped comparisons require `ATELIER_BASELINE`. The earlier reproductions in `/tmp/atelier-00p7-round2-review.test.ts` pass except its obsolete control expecting the old guard to return `["cache"]`; it now correctly returns `[]`. A temporary copy with that control corrected and two new integration tests, `/tmp/atelier-00p7-round3-review.test.ts`, gives 5 pass and 2 fail. Both new failures show existing local content replaced by incoming tracked content. All forge tests use the controlled transport and disposable local repositories. A separate temporary copy of the guard with its trailing directory marker normalized detects the obstruction.

I did not rerun the mutation controls or build binaries. I could not establish PR #395's check conclusions: `pull_request_read` with the repository supplied returns "This thread's project has no recognised remote. Pass host or url." The verdict rests on the code and local checks above.

## Finding 1: Catch-up overwrites ignored local files
Recommendation: fix now
Was: 2-ntcc.1
Response: fixed in c193b8e6b814f84aec8619ff9a64e098f358c618
Now: fixed

The guard now compares status and diff names as byte strings and escapes them only for display. The original ignored filename containing byte `0xff` is preserved by forge catch-up. The repository regression also covers refusal without a forge, an unchanged local base and successful merge after moving the file aside. Finding 3 concerns a different representation of directory entries in the new implementation.

## Finding 2: The checkout guard blocks clean tracked file and directory replacements
Recommendation: fix now
Was: 2-ntcc.6
Response: fixed in c193b8e6b814f84aec8619ff9a64e098f358c618
Now: fixed

The guard selects only untracked and ignored status entries, so clean tracked replacements no longer count as obstructions. The original forge and local reproductions pass. The repository regression covers both replacement directions through both merge paths, checks their resulting contents and clean status, and separately proves that untracked contents inside a directory being replaced are preserved.

## Finding 3: Git's directory entries let ignored nested repositories be overwritten
Recommendation: fix now

`ts/packages/delivery/src/checkout.ts:35-36` leaves Git's trailing directory marker in each loose path, then appends another slash for the descendant comparison. Even with `--untracked-files=all`, an ignored nested Git repository is reported as `!! cache/`, rather than listing each file inside it. With an incoming `cache/a.txt`, none of the three comparisons matches: the descendant comparison asks whether it starts with `cache//`. `inTheWay` returns `[]`, and receive-pack overwrites the ignored local file.

Reproduced through both public merge paths in `/tmp/atelier-00p7-round3-review.test.ts`: approve a branch tracking `cache/a.txt`, initialize a nested repository at `cache` in the base checkout, ignore `cache/` in `.git/info/exclude`, and put `existing local data` in its `a.txt`. Forge catch-up says it brought master up to origin/master; the merge without a forge returns success. Both replace the file with `new tracked content` and advance the local base. The earlier filesystem guard caught this obstruction, so this is introduced by the replacement.

Condition for merge: normalize Git's optional trailing directory marker on `??` and `!!` names before the existing byte-string overlap comparison, preserving the byte representation and lease/checkout protections. Add a regression through each merge path that checks the existing file survives, the local base stays put, and moving the nested repository aside lets the operation finish. The diff must show that normalization and coverage, and the `ci.yml` workflow's `ts` job, which merge waits for, must pass these and the existing raw-byte and clean-replacement tests. That mechanical change and passing check are sufficient without another review.
