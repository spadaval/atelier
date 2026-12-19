---
schema: atelier.review
schema_version: 3
round: 1
commit: 3859cd6f60603fbf553f2bb02a5ff768a9897841
reviewers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3Ad584c38c-607f-49ea-ad66-4066971c5179
model: null
verdict: changes
created_at: 2026-12-19T17:29:29.424Z
---

## Summary

Reviewed the plan of `atelier-wrx4` as it stood at `3859cd6f60603fbf553f2bb02a5ff768a9897841`: `.atelier/missions/atelier-wrx4/mission.md`, `.atelier/missions/atelier-wrx4/decisions.md`, and `.atelier/items/atelier-8ic9/item.md`, checked against the existing TypeScript implementation in `ts/packages/core/src/{git,markdown,repository}.ts`, `ts/packages/cli/src/main.ts`, and `ts/packages/desk/src/{config,programs}.ts`.

I did not read the other round-1 review (`.atelier/missions/atelier-wrx4/reviews/1-0e9f.md`) before recording this verdict.

- **Complexity:** medium — introduces a new `atelier://` destination grammar, an opt-in local source binding outside source repositories, a reusable committed-Git Markdown/mission resolver, and a CLI read path in `ts`, bounded to local read-only behavior with no daemon, writer, or Desk changes.
- **Value:** high — directly satisfies the owner's direction to follow cross-project Markdown heading and mission links at one authorized Git revision without registering folders or guessing checkouts by basename.
- **Risk of merging it:** medium — the plan itself only merges tracker records, but it sets the acceptance contract for a new external link syntax and local authorization boundary; the ambiguities and omitted checks below would allow an incompatible CLI surface, leaky or incomplete denial checks, or an item merge that still misses `mission.md`'s closing criteria.

The scope is well-contained (a single read-only vertical slice with no shrink or reject concern). Four important plan/checklist gaps should be settled before execution.

## Finding 1: Important: Clarify that the CLI resolves only atelier:// links and treats the same-folder relative link as a non-CLI control

Recommendation: fix now

`mission.md` (`## Success criteria`, bullet 1) says: "Run the CLI against two disposable repositories with the same basename. Record the old failure and the new result for a decision, its heading, its mission and a same-folder relative link." Grouping the same-folder relative link under "Run the CLI against..." and asking for an "old failure and the new result" conflicts with `decisions.md` ("Within a checkout keep ordinary relative links"; at `6243ce498` the sibling link already opened, and the resolver must not consult the working tree) and with `atelier-8ic9` bullet 3 (reject malformed/escaping addresses and keep reads committed-only).

As written, an implementer could either teach the CLI to read working-tree relative paths (breaking the committed-Git-blob boundary and `atelier://` grammar) or reject relative paths in the CLI and test the sibling file on disk (leaving `mission.md` bullet 1 literally unmet).

Rewrite `mission.md` (`## Success criteria`, bullet 1) and `atelier-8ic9` (`## Ready for review`, bullet 1) to state clearly that the CLI resolves only `atelier://` links (and rejects relative paths as unsupported/malformed), while the same-folder relative link is an ordinary Markdown control in the note repository verified to stay unchanged and openable without Atelier.

## Finding 2: Important: Specify what a heading link returns and cover fragment-less and mission-fragment cases

Recommendation: fix now

Two core contract points for the reader output and reusable API are left ambiguous:

1. `decisions.md` says a read returns "its ID, the project, the repository-relative destination, the matching line where relevant and the source text", and `atelier-8ic9` bullet 1 says to "check the actual Markdown and mission body." Neither specifies whether following a heading link (`atelier://kite/docs/Power%20plan.md#dusk`) returns the **matched heading section** (to the next heading of the same or higher level) or the **full file** plus a matching line number. That directly changes both CLI usability on longer notes and the contract "other readers" depend on.
2. `mission.md` (`## Success criteria`, bullet 1) calls for "a decision, its heading, its mission" plus "Open a new folder without changing the mapping", whereas `atelier-8ic9` bullet 1 only checks "the two links in the mission trial" (`...md#dusk` and `@mission/kite-q123`). A fragment-less Markdown document link (`atelier://kite/docs/Power%20plan.md`), a link into a newly added subfolder, and whether `#fragment` is supported or rejected on `@mission/<id>` links are not pinned down in the acceptance checklist.

Specify in `decisions.md` and `atelier-8ic9`: (a) whether a heading link returns the matched section, the full blob, or both (and note that YAML frontmatter `#` comments must not match as headings, since `@atelier/core`'s `unfencedLines` only skips fenced code blocks); (b) that `atelier-8ic9` bullet 1 tests a fragment-less decision link, a heading link, a new-folder link, and a mission link; and (c) whether fragments on `@mission/<id>` links are supported or rejected.

## Finding 3: Important: Tighten security and bounded-read checks in atelier-8ic9 for non-grants, inappropriate blobs, duplicate grants, and checkout roots

Recommendation: fix now

Several security and reliability rules decided in `mission.md` and `decisions.md` are missing or too vague in `atelier-8ic9`'s `## Ready for review` checklist to prevent a flawed implementation from passing:

1. **Non-grant isolation:** `decisions.md` rules that "An origin, a folder name, permission to execute an extension and permission to read program summaries each fail to establish a document grant" and requires "the same public response for an unknown or ungranted key." `atelier-8ic9` bullet 2 tests `identical basenames` and `revoked access after success`, but does not require proving that a checkout with only a matching `origin` remote, `atelier trust`, or a Desk `[[program_repos]]` entry still returns the exact same public denial as an unknown key.
2. **Bounded reads and "inappropriate blobs":** `mission.md` Authority delegates "bounded read behavior", while `atelier-8ic9` bullet 3 says only "reject ... inappropriate blobs." In `ts/packages/core/src/git.ts`, `Git.file()` and `Git.blobs()` neither verify regular file modes (`100644`/`100755`, vs. `120000` symlinks and `160000` submodules) nor enforce a byte cap before `git cat-file` (unlike `ts/packages/desk/src/programs.ts`, which checks mode and size from `ls-tree -l` first). Without defining "inappropriate blobs" concretely (non-regular modes including submodules, binary/non-UTF-8 content, non-Markdown targets if restricted, and a documented maximum byte size checked before reading contents), this criterion is not objectively checkable.
3. **Duplicate grants and checkout-root enforcement:** `decisions.md` requires "one unambiguous choice" but does not state whether a duplicate mapping for one key fails only that key (without leaking paths) or invalidates the whole mapping file (breaking unrelated valid keys, as `desk/src/config.ts` does). Likewise, because `git -C` silently traverses up to a parent repository when a target directory is a subdirectory or an emptied nested checkout, the resolver must verify the mapped directory is a Git checkout root (as `programs.ts:54` does with `rev-parse --show-prefix`) so a moved checkout cannot silently open a parent repository.

Update `atelier-8ic9` (`## Ready for review`, bullets 2–3) and `decisions.md` to require: (a) tests showing `origin`, `atelier trust`, and Desk `[[program_repos]]` each produce the same public denial as an unknown key; (b) explicit rejection criteria and tests for non-regular Git entries (symlinks, submodules, trees), binary/invalid-UTF-8 blobs, and oversized blobs bounded before reading; (c) defined per-key vs. whole-file duplicate-grant behavior with no path leakage; and (d) checkout-root verification.

## Finding 4: Important: Carry mission.md's repair-cost accounting, Git revision check, and two-tree cleanliness check into atelier-8ic9

Recommendation: fix now

`atelier-8ic9` is the only item filed for `atelier-wrx4`, so every objective check in `mission.md`'s `## Success criteria` must be carried by `atelier-8ic9`'s `## Ready for review` checklist. Three required checks were dropped or narrowed:

1. `mission.md` bullet 3 requires including "**the cost of repairing a broken link**", whereas `atelier-8ic9` bullet 4 asks only to document "how to repair links."
2. `mission.md` bullet 2 requires checking "**both Git trees** for unintended writes", whereas `atelier-8ic9` bullet 1 checks only that "the target stays untouched" (omitting the source/note repository).
3. `mission.md` bullet 1 requires "Verify the revision and contents against Git", whereas `atelier-8ic9` bullet 1 checks "the actual Markdown and mission body" without explicitly requiring verification of the returned commit SHA against Git.

Update `atelier-8ic9` (`## Ready for review`, bullets 1 and 4) to require verifying the returned commit SHA against Git, checking both the note and target Git trees for unintended writes, and recording the concrete cost of repairing a broken link (steps/edits per incoming reference after a rename) in the documentation and Report.

## Finding 5: Useful: Document single-commit path-binding limits for unmerged missions and replaced checkouts

Recommendation: defer

The single-commit local path+branch design is intentionally simple, and `mission.md` already names several untested limits (remote access, client rendering, long-term recall). Two additional operational limits inherent to the design are currently unstated:

1. **Proposed (unmerged) missions:** In Atelier, a proposed mission lives only on its own branch until merged (`ts/packages/core/src/repository.ts`). Because the resolver reads one commit on the binding's single branch and never follows other refs, `atelier://<project>/@mission/<id>` will only find missions committed on that branch, not unmerged proposals.
2. **Checkout replaced at the same path:** Because the local binding stores path and branch without a repository fingerprint, replacing the bound directory with a different repository that shares the same branch name will open the replacement checkout. The "wrong checkout never opens" guarantee guards against basename/origin guessing and stale/missing paths, not swapping another repository into the exact bound path.

Add a brief note in `decisions.md` (and/or `mission.md`'s limits) naming both limits so readers and future clients do not assume unmerged mission discovery or cryptographic repository pinning.
