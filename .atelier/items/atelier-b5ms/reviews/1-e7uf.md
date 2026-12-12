---
schema: atelier.review
schema_version: 3
round: 1
commit: e762105e18fe91b919e10c1ebf8d1ae1db8b5e44
reviewers:
- thread:delegated-task:command%3Amcp%3Aa8694f55-7137-4a6c-9c3b-7754b8199f6a%3Adelegate-task%3A7bea5d15-abc6-4947-bbdc-51564f487b18
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T16:46:49.033174841Z
---

## Summary

I reviewed the diff at e762105e18fe91b919e10c1ebf8d1ae1db8b5e44, compared the hook and transition rules with the Rust sources, and inspected the component standards, workflow guidance, eval helpers, delivery controls and CI job. The focused Bun files `reader.test.ts`, `hooks.test.ts`, `components.test.ts`, `forms.test.ts` and `publish.test.ts` passed: 102 tests in total. `bun test/controls.ts --texts` found all 98 guards exactly once. Disposable repository probes compared Bun with the installed Rust 0.10.0 tool and reproduced findings 1 and 2; a separate CLI probe reproduced finding 3.

Complexity: high. The change crosses record validation, Git hooks, review output, workflow guidance and the mutation-test runner.

Value: high. The runtime cutover needs to preserve the protections around hand-edited records and the instructions agents follow.

Risk of merging it: high. The remaining validation gaps silently accept records the previous hook refused, and repeated briefs omit review standards.

The presentation drops are justified: post-checkout status, the moved-component notice, the post-approval notice, component lines in show and log, and the history filters have documented ways to retrieve the underlying information. The pre-push exception can also go because a local merge no longer pushes the base. The documented log mapping and list filters have focused tests. Dropping record validity is different: it removes a guard rather than a presentation, as finding 1 explains.

Splitting the eval migration is reasonable given the changed plan, review and commit semantics documented in atelier-gfm4. It must preserve the dependency that kept Rust removal behind working Bun evals; see finding 4. I did not independently reproduce the reported 47-of-48 scenario count, run live model evals, build or test Rust, or rerun all 98 mutations. The reported controls run and the explicit omission of unwritable's race-only branch guard are clear; the runner checks clean baselines and requires a named JUnit failure. The PR's ts, controls and evals jobs were still running when inspected, so I could not confirm their completed results.

## Finding 1: Critical: the pre-commit record-validity rule is still missing
Recommendation: fix now

The first Done when line requires the pre-commit record rules to be ported or dropped with a reason. `ts/packages/cli/src/hooks.ts:106` calls `validateRecord`, but that helper only parses the record, checks its directory ID and parses responses/findings; it does not preserve Rust's record-validity rule. In an otherwise valid repository, staging an item with its Goal section removed returns code 0 from Bun and code 1 from the installed Rust hook, which reports the missing Goal. Staging `blocked_by: [t-missing]` likewise passes Bun and is refused by Rust because the blocker does not exist. These probes used the legacy Done when heading so the comparison had no checklist-version mismatch.

The README acknowledges reading each record alone, but that neither accounts for losing intrinsic checks such as Goal/checklist sections nor justifies losing reference validation. Saying operations and merges use the same reader does not supply the missing protection for records committed by hand. Restore the staged-record validity checks, judging references against the index and reporting problems on changed records, or explicitly propose and justify the individual dropped safeguards. Add coverage for missing required sections and invalid staged references, including references added in the same commit.

## Finding 2: Important: quoted TOML keys bypass the schema-version type check
Recommendation: fix now

`ts/packages/core/src/records.ts:313` looks only for a bare `schema_version` key in the source text. TOML also permits quoted keys. A configuration containing `"schema_version" = 3.0`, `slug = "t"` and `base_branch = "master"` passes Bun's reader and pre-commit hook because Bun parses the float as 3 and the regular expression finds no token to reject. The installed Rust hook refuses the same staged configuration with `invalid type: floating point 3.0, expected u32`.

Make the integer check cover the actual top-level TOML key, including both quoted-key forms, without treating assignments inside multiline strings or other tables as that key. Test quoted integer keys that must remain valid and quoted float/exponent forms that Rust rejects.

## Finding 3: Important: reopening a review loses its component standards
Recommendation: fix now

`ts/packages/cli/src/main.ts:505` adds standards only when the operation returned `d.written`. Reopening the caller's existing review returns `written: null` in `lifecycle.ts`, although it still prints the review brief. In a repository with components enabled and a touched component carrying guidance, the first `atelier review t-a` prints that guidance; the second identical call prints neither the standards nor the guidance. `atelier brief t-a` also omits them.

Include standards whenever an item's review brief is rendered, using the commit held by that review, rather than conditioning them on a new record write. Cover the second review call and the standalone brief command so a reviewer resuming work receives the same standards.

## Finding 4: Important: the eval split no longer blocks Rust removal
Recommendation: fix now

The new `.atelier/items/atelier-gfm4/item.md:10` makes the eval port depend on atelier-b5ms, but nothing makes Rust removal depend on the eval port. `.atelier/items/atelier-zsqd/item.md:10` still lists atelier-b5ms among its blockers and does not list atelier-gfm4. Previously that dependency included b5ms's Bun-evals checklist line. After this split, completing b5ms releases the removal item while the eval job still builds Rust and `test.sh` defaults to `target/debug/atelier`.

Keep the split, and add atelier-gfm4 as a blocker of atelier-zsqd, or preserve the same ordering through an equivalent explicit dependency. This keeps a separate eval-port change reviewable without allowing the runtime it still needs to be removed first.
