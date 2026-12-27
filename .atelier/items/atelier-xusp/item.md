---
schema: atelier.item
schema_version: 3
id: atelier-xusp
title: Let a project replace one guide without losing other additions
status: approved
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-cdgo
implementers:
- thread:delegated-task:command%3Amcp%3Abc92a832-32a1-4273-936a-52622111bf6d%3Adelegate-task%3Ab1ac422c-1563-4d65-9768-d8b1e7bcb0fb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:24:53.875Z
---

## Goal

Allow a project to replace one bundled document explicitly. A project that
already appends Markdown must see the same parts in the same order after
the upgrade. A standalone project document still works.

## Ready for review

The lead refined these cases after atelier-cdgo and atelier-9lf6. Each is
shown with the compiled CLI on real base revisions in disposable projects,
under both workflows, in text and in the supported JSON.

- [x] Default, addition, standalone and replacement: a project with no guidance, one that appends to a bundled guide, one with a standalone document, and one that declares a replacement in the accepted policy. A test pins the output an appending project had before this change. The catalog, the document, its reported origin and the pointers of `status`, `start` and `review` agree in each.
- [x] A replacement affects only its address. A neighbouring guide and other additions are unchanged. The source of the effective document is reported. Undo is removing the declaration, and the text when appropriate, shown end to end.
- [x] Duplicate, unknown and dangling targets, and missing or empty replacement text, are refused against the configured workflow's catalog with a message that names the address. A malformed policy fails as before.
- [x] A replacement declared or edited only on a branch has no effect until it is on the base, so a branch cannot change the review guidance applied to itself. A replaced role leaves the procedures and command output a tracked agent is pointed to. No guide read imports or runs project code or an extension. The documents say which addresses may be replaced, which may not, and why.
- [x] With a `--workflow` selection that lacks a declared target, and with a valid but unanchored policy, `guide` and `status` exit 0, keep bundled text and ordinary additions, skip the inapplicable replacement and its body, and say in text and JSON what was ignored and why. The unanchored warning and the extension trust rules are unchanged.
- [x] An old client refuses the new policy key visibly: the Report shows what the installed 0.13.0 prints. The documents give the minimum supporting version. Current projects need no configuration change.
- [x] `docs/product.md`, `docs/design.md` and `ts/README.md` cover replacement, with a migration and undo example.

## Scope

Markdown policy, composition, tests and a documented migration and undo
example. Keep the extension trust model and lifecycle unchanged.

## Report

A project can now put its own text in place of a bundled role or standard:

```toml
# .atelier/workflow.toml, on the base
replace = ["role/lead"]
# the text is .atelier/guidance/roles/lead.md
```

**Before any project opts in, every host that reads it needs a new build.** The
installed 0.13.0 refuses such a policy, and with it every item merge in that
project (box 6).

### Design

`readPolicy` reads the list. One function, `catalog` in
`ts/packages/workflow/src/guide.ts`, checks it and builds everything a read
serves: the list, each document and the seats' pointers. They cannot disagree,
because nothing else composes parts.

- **Can be replaced:** every role and standard of the workflow the policy
  configures.
- **Cannot:** any procedure. All of them name tracker commands, and
  `procedure/review` holds the scales a reviewer judges by. One rule by kind
  needs no list to maintain, and a test fails if a bundled procedure names no
  tracker command, or a role or standard names one. A project still adds to a
  procedure. This is stricter than "any bundled document" in the Goal.
- **A wrong address does not stop `merge`.** Item merges read the base's policy,
  so refusing there would block the item that restores a lost file. `guide`
  fails, `status`, `start` and `review` say why, and `brief`, `validate` and
  `merge` go on.

### Evidence, by box

The new tests are the `atelier-xusp` block of `ts/packages/cli/test/guide.test.ts`,
35 of them. Each runs the compiled CLI on disposable repositories outside the
source tree.

1. **Four kinds of project.** Each runs under both workflows. The list, every
   changed document, its origin in text and JSON, and what `status`, `start` and
   `review` name are compared. One test holds the exact text and JSON of an
   appending project. I also compared a build of 6940654c1 with this one on 12
   projects that declare nothing (no guidance, additions, a standalone
   document; both workflows; base named or not): 656 `guide` and `status`
   outputs are the same bytes, but for the version number in `status --json`.
2. **Only its address, and undo.** All documents are read before, with the
   replacement, and after each of the two undo steps. Only `role/lead` changes,
   and the end equals the start.
3. **Refusals.** Fourteen wrong policies, each read with the base named and not
   named, with another `--workflow`, and through `status`.
4. **Trust.** An item branch that replaces `role/reviewer` and edits an existing
   replacement goes through submit, review and merge. Until the merge, `guide`
   and `review` give the base's text, also from the branch's own checkout. After
   it the replacement counts and `procedure/review` is still the bundled one. A
   marker file shows that no extension or `atelier.ts` runs, trusted or not.
5. **Left out, and said.** Both cases exit 0, in text and JSON. After
   `git config atelier.base master` the same project's replacement applies.
6. **An old client.** The installed 0.13.0, for `guide role/lead`:

   ```
   `guide` refused:
   - .atelier/workflow.toml has unknown settings: replace; it takes `workflow` and `extension`
   ```

   It exits 1. `brief` and an approved item's `merge` refuse with the same
   words. `status` and `review` exit 0 and print `Guidance could not be read:`
   with them. The minimum is 0.13.0 as released, which is not tagged yet. The
   installed build calls itself 0.13.0 too, so the documents tell builds apart
   by `atelier status --json`: `version` 7 or more has `replace`.
7. **Documents.** `ts/README.md`, "Replacing a bundled role or standard", has the
   migration, a way to preview a branch, and the undo. I ran each as written. A
   test takes the preview out of the README and runs it on a branch whose
   forge's base has moved on, once with a good policy and once with a wrong one.
   `docs/product.md`, `docs/design.md`, `docs/product/agent-factory.md` and the
   changelog have the rest.

Six new negative controls and the two whose text moved were each removed, and a
test caught each.

### Also changed

- `status --json` is version 7, by the README's rule for a change a client can
  notice. `guidance.skipped` is there only when something was left out. Pi's
  extension takes 6 or later, and its tests pass.

### After round 1

All three findings held.

- **1-777e.1:** the CLI's own test still expected `status --json` version 6. I
  had not run that file. I searched the tree, and nothing else pins 6: Pi's
  extension takes 6 or later, and no eval fixture or recorded parity answer
  holds the version.
- **1-777e.2:** the documented preview cloned the repository, so the clone had
  the real base as `origin/master` and read that once it had moved. The new
  one pulls the branch into an empty repository with no remote. The old one
  fails the new test.
- **1-777e.3:** a procedure the configured workflow does not bundle is now
  called that, not said to be "printed after the bundled one".

### Found, and filed as atelier-poa2

A base policy that does not parse blocks every item merge, the one that fixes it
included, and `ATELIER_SKIP` does not pass it. That was so before this change.
`replace = "role/lead"`, a string and not a list, falls into it. No check reads
a branch's policy before it lands, so a mistake shows only on the base, or in
the documented preview.

### Not tested, or uncertain

- macOS and Windows were not run.
- No agent has read a replaced role in real work.
- The full suites and all 40 negative controls run in CI, not here.
- Blank means whitespace only. A file that holds just a comment counts as text.

### Responses

- 1-777e.1: fixed in d88285f3374e9a6ca7733bc42ba07825f087181d
- 1-777e.2: fixed in 89522aca908d7837685e857a48b1a26caaebd277
- 1-777e.3: fixed in 89522aca908d7837685e857a48b1a26caaebd277
