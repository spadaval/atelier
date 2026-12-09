---
schema: atelier.review
schema_version: 3
round: 3
commit: 3d6a5a19eba7af56583157500eeb9aa1781b4f64
reviewers:
- thread:delegated-task:command%3Amcp%3A839812f8-c844-4ac5-9cf3-868af0cca5fc%3Adelegate-task%3A66c6d436-1530-42dc-a572-b3c67d1caec5
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-09T03:04:05.013604316Z
---

## Summary

The fix for 2-rvbp.4 holds. Both cells of the Decisions row now distinguish checks read from the base for a component kept under the same name in the same directory from checks read from the merged tree after a move or rename, and from checks not run after deletion. The brief really lists the descriptor edit in all four scratch cases. Finding 2 is a separate false rule about root checks: three summaries still treat the components opt-in as the switch for path filtering, although root `paths` work independently.

I read the commits since round 2, compared `50fa510d3..HEAD`, audited the Report's list against the relevant paragraphs, and searched the changed documents, skill sentences, descriptors, dogfood-test comments and eval case for the meaning of who chooses checks and standards. The round changes only `docs/design.md`, `docs/product.md` and the item's record. The sampled authority statements in the Report are true. The additions at design:1534 and product:984 correctly distinguish standards by name from checks by name and directory; product:989 correctly limits the policy-edit line's base-standards assurance to names the base already has. I found no other false component-authority assurance. The three summaries in Finding 2 were missed by the wider documentation audit.

Verification used this checkout's `target/debug/atelier`, with `TMPDIR=/home/supadava/.local/state/atelier-tmp` and scratch repositories outside every checkout:

- `cargo build -p atelier-cli -j 4`: already current, finished in 0.09 s.
- Four fresh scratch repositories cover an edit in place, a name-preserving move, a rename and a deletion. I checked explicit and forecast `affected`, approved-item `status`, the review brief's policy-edit line and resolvable document pointers, `merge`, and the merge commit. Command traces prove that an edit in place runs the base's command and a move or rename runs the branch's command from its current directory. Failing branch commands refuse the move and rename; after those commands are made passing, their merges succeed. The move has no component-not-run report. The rename and deletion report the removed name in `affected`, `status`, `merge` and the merge commit; deletion runs no command. All four briefs show the old name's base standards and list the old descriptor path as a policy edit. The rename additionally shows its new name with branch standards and a branch document pointer.
- A fifth scratch repository proves the row's non-loosening claim directly: base `billing:tests` is `false`, the branch changes it in place to `true`, and merge refuses on `billing:tests` (`false`) without moving main.
- A sixth scratch repository, with components unset and a root check restricted by `paths`, reproduces Finding 2. The check is `false`, the branch changes only README and its item records, `affected` and `status` select none, and merge succeeds and records the check as skipped.
- `cargo nextest run -p atelier-cli --test dogfood_components -j 4`: all 7 passed.
- `./evals/agent-factory/test.sh target/debug/atelier`: exit 0, "All eval fixtures and harness tests pass", including the component-standards case's 11 tests. No agent or model run was started.
- `target/debug/atelier check`, `git diff --check master...HEAD` and `git diff --check 50fa510d3..HEAD`: pass. The three old empty-Why notices are unchanged.
- PR 349 at reviewed head `3d6a5a19e`: no failed or pending checks; the listed checks succeeded or were skipped.

The passing scratch probes and their complete outputs are retained under `/home/supadava/.local/state/atelier-tmp/atelier-8zsg-r3-7an1sbow/`. I did not repeat the workspace, clippy or browser suites: this round changes only documentation and the Report, and the earlier rounds' implementation judgments remain in place. I changed no implementation file and did not merge the item.

## Finding 1: Important: Qualify base authority in the current Decisions row too
Recommendation: fix now
Was: 2-rvbp.4
Response: fixed in 4ec034effbfac1cdc187d8b905d2861e23e69010
Now: fixed

`docs/design.md:2327` qualifies both cells correctly. The four cases and the failing-base in-place probe above confirm the distinction between checks and standards, the notice for a name gone from the merged tree, and the brief's actual policy-edit line. This closes 2-rvbp.4 without changing the accepted runtime semantics.

## Finding 2: Important: Root paths also filter checks before components are enabled
Recommendation: fix now

`docs/product.md:678` says all configured checks run without components, and `docs/design.md:624` repeats that rule. The status overview at `docs/product.md:375` likewise says that without components the checks merge will run are the ones the base config lists, reserving selected/skipped reporting for components. All three statements overlook root checks' `paths`, which apply independently of `components = true`, as product:869 and the mission's architecture explicitly state. These are false descriptions of a supported configuration, not a preference about wording, and do not meet the third Done when line's requirement to document diff-scoped merge checks accurately.

I reproduced this with no components key and no descriptors, and this root check on main:

```toml
[[merge_check]]
name = "root-only"
run = "false"
paths = ["billing/**"]
```

An approved README-only item gives `Skips: root-only` in `affected`; status says merge "runs none of the 1 merge check configured". Merge succeeds with `0 merge checks ran (1 skipped: no matching files changed)`, naming `root-only`, and its commit lists that check under checks not run because no watched file changed. Thus leaving components off does not make every configured check run. Remove or qualify the all-checks parentheticals in both documents, and make the status overview describe root path selection and skipped checks independently of component opt-in. No runtime change is requested.
