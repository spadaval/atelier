---
schema: atelier.review
schema_version: 3
round: 4
commit: 4cadb0aec34a2c27bd6f0f9969702ea74058296b
reviewers:
- thread:delegated-task:command%3Amcp%3A6cfa0797-5fa9-4f21-9b53-7b8db84ea6d5%3Adelegate-task%3A0c6a6e7f-db24-4d28-9896-563e0d4bc7b2
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-09T03:22:41.381594240Z
---

## Summary

The fix closes 3-7lbz.2. The three summaries now describe the selected checks and refer to the selection rule instead of tying path filtering to `components = true`. They are true for the old policy with no extension, root `paths` with components off, and components on. I found no new condition or blocking defect.

I read `898474568..4cadb0aec`, the lead's ruling, and the Report's round-3 audit. The diff changes only `docs/product.md`, `docs/design.md`, `AGENTS.md` and the item's record, as claimed. It changes no descriptor, implementation, test, skill, configuration, CI, version or changelog.

I checked each of the seven additional corrections against the binary and its code:

- `docs/product.md:858` and `:1087`, `docs/design.md:415` and `:2325`, and `AGENTS.md:147` correctly distinguish applying component checks and standards from validating descriptors. `components/select.rs` validates the merged catalog before the components guard; `check.rs` validates the checkout and whole index independently of the key; `Touch::read` gates standards on the base's config. Scratch probes below confirm all three validators still refuse an invalid descriptor with components unset, while a valid descriptor contributes no component check or brief section.
- `docs/product.md:1013` correctly conditions the item's `Components:` line on the base's opt-in. `views::components` has that guard; both off policies omit the line and the opted-in policy prints it.
- `docs/design.md:1547` correctly limits unchanged wording to a policy using none of the extensions. `Selection.extended` includes the components key and root `name`, `cwd` or `paths`; `checks_ran` preserves the old merge wording only when it is false. The scratch runs exercise the old output and the named, scoped output with components off and on.

None of these corrections removes information a reader needs. The Opting in, Which checks a merge runs, and Validation and the cache sections give the root-field rule, the selection rule and the three validation views explicitly.

I also searched all four documents independently for component/descriptor behavior, opting in, root fields, selection, skipped-check reporting and configured checks, then read the surrounding paragraphs. The sampled "already true" entries hold: product:296/298/302 (commands), :561 and :963 (brief), :645 and :867-887 (root versus component checks), :919 and :1031 (validation), :927 (old wording), :991-1023 (post-approval coverage and views); design:438, :1293-1297 and :1544-1547; README:236-243 and :436-437; AGENTS:79. I checked post-approval gating through `entered` and `Touch::read`. Product:721-726, outside the Report's list, correctly predicates skipped-check reporting on a policy that scopes its checks, not on components alone. I found no missed or wrongly classified sentence of this class. The accepted descriptor-authority rules and the lead's settled no-gos remain as the earlier rounds judged them.

Verification used this worktree's binary and `TMPDIR=/home/supadava/.local/state/atelier-tmp`:

- `cargo build -p atelier-cli -j 4`: already current, finished in 0.09 s.
- Six fresh scratch repositories cover documentation and component-source changes under each of the three policies. Assertions check explicit command execution traces, root `cwd`, root checks without `paths` on both changes, selected/skipped checks, approved-item `status`, review guidance, `show`, `log --component`, merge output and the merge message. Only the opted-in component-source change runs the component's check and receives its review standards. A root check's `paths` filters it with components off too.
- A seventh fresh scratch repository with components unset proves `check` rejects a worktree-only invalid descriptor while pre-commit reads the valid index; after staging it, pre-commit rejects it. With the invalid descriptor committed and only an unrelated document staged, pre-commit still rejects it. `merge` refuses the invalid merged descriptor without moving main, and succeeds after the valid descriptor is restored. Scratch checkouts end clean.
- `cargo nextest run -p atelier-cli --test dogfood_components -j 4`: all 7 passed.
- `./evals/agent-factory/test.sh target/debug/atelier`: exit 0, "All eval fixtures and harness tests pass", including all 11 component-standards tests. This runs fixture tests, not agents or model evals.
- `target/debug/atelier check`: every record and all 6 descriptors valid. The three old empty-Why notices are unchanged.
- `git diff --check 898474568..HEAD` and `git diff --check master...HEAD`: pass.

Passing scratch probes, complete command outputs and summaries are retained under `/home/supadava/.local/state/atelier-tmp/atelier-8zsg-r4-vm8m/run4/`; their script is beside that directory. I did not repeat workspace, clippy or browser suites for this documentation-only round. No implementation file was edited and the item was not merged.

## Finding 1: Important: Root paths also filter checks before components are enabled
Recommendation: fix now
Was: 3-7lbz.2
Response: fixed in 1c05282e05ab0314f8b374466aa396bae5645967
Now: fixed

`docs/product.md:374` and `:677` and `docs/design.md:624` no longer say every configured check runs with components off. The three-policy probes and the shared selection code confirm that their current wording describes the supported policies correctly. The detailed rule at product:877-887 still explains both root path selection and the separate component opt-in.
