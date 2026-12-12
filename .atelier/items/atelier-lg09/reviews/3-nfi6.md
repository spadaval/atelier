---
schema: atelier.review
schema_version: 3
round: 3
commit: df71dbb8702f87074fc8a7146a86b93d66e43483
reviewers:
- thread:delegated-task:command%3Amcp%3Ae63a1036-beb0-4a61-8881-aa0edccc5ca2%3Adelegate-task%3A4d6d1bf7-3a5c-4fe9-a277-e1b013da3f26
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T06:38:05.164841565Z
---


## Summary

I reviewed the changes since round 2, from c138a298cc095bb18b2a349ff1e7cd748d2c575a to df71dbb8702f87074fc8a7146a86b93d66e43483, concentrating on e0c132c503db69a6a86fda24902326a5258dfe21 and the two carried findings. I left the earlier rounds' judgments of unchanged requirements and code in place.

In `ts/`, `bun test packages/core/test/base.test.ts` passed all 27 tests and `bun run typecheck` passed. Independent disposable-repository checks confirmed that `Git.ref`, `resolveBase` and `openRepository` refuse both dangling and cyclic symbolic base refs, name the affected ref, and still accept genuinely absent and readable tracking copies. A separate disposable repository reproduced the remaining remote-ownership failure below through both public readers, with a passing control obtained by removing only the nested symbolic `HEAD`.

I did not rerun the full suite, the six real-history comparisons or the author's guard-removal controls. The PR tool could not read CI for PR #374 because this review thread has no recognised remote. There is one remaining fix-now finding, so the verdict is changes.

## Finding 1: Reject broken base refs instead of silently selecting the local base
Recommendation: fix now
Was: 2-3m8g.1
Response: fixed in e0c132c503db69a6a86fda24902326a5258dfe21
Now: fixed

`Git.ref` now uses `symbolic-ref --no-recurse` before declaring an unlisted ref absent. The cyclic tracking ref is detected and refused, with the ref and its immediate target in the error. I verified this directly through `Git.ref`, `resolveBase` and `openRepository`. The dangling-ref and absent-copy controls also behave correctly, and the existing malformed-ref regression passes. This resolves the carried finding.

## Finding 2: Critical: An ordinary branch ending in HEAD can make another feature branch the trusted base
Recommendation: fix now
Was: 2-3m8g.3
Response: fixed in e0c132c503db69a6a86fda24902326a5258dfe21
Now: kept

The original nonsymbolic `feature/HEAD` example is fixed, as is the symbolic variant under a saved remote. The ownership failure remains when the parent remote is discovered through its symbolic default instead of `git remote`.

At `ts/packages/core/src/repository.ts:282`, `owned` captures a snapshot containing only the saved remotes. The loop at lines 284-289 adds unsaved remotes to `remotes` without updating that snapshot. After accepting `refs/remotes/up/HEAD -> refs/remotes/up/master`, it therefore still accepts `refs/remotes/up/feature/HEAD -> refs/remotes/up/feature/master` as evidence of a separate remote named `up/feature`. Refreshing `owned` at line 312 happens after this invented remote has already been accepted.

I reproduced this in a disposable repository with `atelier.base=master`, no saved remotes, and a real master's configuration with slug `t` and no forge. `refs/remotes/up/master` pointed at that master and `refs/remotes/up/HEAD` symbolically named it. The unmerged `feature/master` commit changed the slug to `other`, named forge `up/feature` and added item `t-z9`; its tracking copy was `refs/remotes/up/feature/master`, with a symbolic `refs/remotes/up/feature/HEAD` naming that copy. Both `resolveBase` and `openRepository` selected the feature commit as the base, returned slug `other` and treated `t-z9` as a base item. Removing only `refs/remotes/up/feature/HEAD` restored the real master, slug `t` and no forge.

The Report limits its overlapping-unsaved-remotes ambiguity to names where neither has a symbolic `HEAD`. This example has the parent's symbolic default, so that limitation does not cover it. The new tests cover an unsaved parent with an ordinary nested `HEAD`, and a saved parent with a symbolic nested `HEAD`, but never combine the unsaved parent with the symbolic nested `HEAD`.

Make ownership include parent remotes established from symbolic defaults before accepting nested defaults. Add this combined regression and require both public readers to retain the real master's tip, slug and base records. Preserve the existing saved and unsaved slash-containing remote tests. Until then, the same feature-branch configuration can still become the configuration trusted as the base's.
