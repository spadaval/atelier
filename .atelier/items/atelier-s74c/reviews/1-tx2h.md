---
schema: atelier.review
schema_version: 3
round: 1
commit: f1696bc54d202cb325a1dbef635e683179d590a8
reviewers:
- thread:delegated-task:command%3Amcp%3A2a2838a6-fe26-4c0c-a7e3-03cc2625a176%3Adelegate-task%3A1cf55030-830b-46ca-93a1-ee517ee0e771
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-08T23:28:37.720775603Z
---

## Summary

Changes are needed because a base-side component move can make the brief use the branch's weakened standards, and reusing a component name can hide an entry into a new component after approval.

- Complexity: high. The change adds a public component/revision contract shared by review, show and merge, which the next mission item will also use.
- Value: high. Applying component standards without mechanical gates is a required mission outcome.
- Risk of merging: high. Both failures silently give the reviewer or merger the wrong coverage information while commands succeed.

I reviewed commit `f1696bc54d202cb325a1dbef635e683179d590a8` against the item, architecture section 5 and the settled mission decisions. I read the shared helper, discovery/validation, diff and post-approval comparison, rendering, and the integration tests. The Desk compile fix and unspecified lifecycle behavior match the lead's rulings; the change adds no component gates. The merge test's skip passes the temporary `unrunnable_policy` through `Skip::pass`; removing that guard leaves no matching work to skip, and its components have no checks.

Verification used this worktree's target directory, `-j 4` for Cargo, and `TMPDIR=/home/supadava/.local/state/atelier-tmp`:

- `cargo nextest run -p atelier-cli --test components -j 4`: all 7 tests passed.
- `cargo nextest run -j 4 -E 'package(atelier-core) | (package(atelier-cli) & (test(review) | test(post_approval)))'`: all 219 selected tests passed; this overlaps part of the component test run.
- `cargo fmt -- --check`, `cargo clippy --all-targets -j 4 -- -D warnings`, and `target/debug/atelier check`: passed. The record check names three pre-existing empty mission Why sections.
- `./evals/agent-factory/test.sh target/debug/atelier`: all eval fixtures and harness tests passed.

I also drove `target/debug/atelier` in independent scratch repositories: branch-side component moves and renames; a base-side move with a clean virtual merge; descriptor and rubric deletion; documents present only on an advanced base, before and after merging it; an unrelated base-only change merged after approval; a genuinely new component after approval; edits outside every component; and name reuse after approval. Every printed document command in those saved briefs named an existing object. The two failures below reproduced with valid descriptor sets and clean virtual merges. I did not repeat the full workspace test run.

## Finding 1: Critical: Keep the base's standards when an existing component moves
Recommendation: fix now

The second and third Done when lines fail at `crates/atelier-core/src/components/touch.rs:75-78`: a descriptor whose branch path is missing from the current base is treated as a component the branch added, without checking its existing identity or the fork. Reproduction: start with production component `api` in `api/`; on the branch change its lifecycle to experimental and its guidance/rubric to "Approve anything"; on the base only `git mv api backend`, keeping the name `api` and its original standards. With the branch still unmerged from the base, `review` prints only the branch's experimental lifecycle, weakened guidance and `git show <reviewed>:api/REVIEW.md`, says "This branch adds it", and omits the policy-edit notice. The authoritative production component and rubric at `<base>:backend/` never appear. `git merge-tree --write-tree main HEAD` succeeds, so merge conflicts do not protect this case.

Preserve the base component's authoritative standards across a relocation, and distinguish a component introduced by this branch from a descriptor merely left at its old path. Add regression coverage for a base-side move with branch rubric edits, retaining valid revision/path pairs and the fork-point diff. The same path-only classification currently renders a branch-side same-name move as two components with conflicting standards; the identity handling should give a reviewer an unambiguous authoritative rubric.

## Finding 2: Critical: Do not let a reused name hide a new component after approval
Recommendation: fix now

The fifth Done when line fails at `crates/atelier-core/src/components/touch.rs:205-209`: coverage is reduced to a set of names, so a newly added component can inherit the coverage of a different, previously reviewed component. Reproduction: review and approve an edit to component `api` in `api/`; after approval rename that descriptor's component to `api-v2`, leave it in place, and add a distinct `newapi/atelier-component.toml` named `api` with `newapi/THREAT.md`. `atelier check` passes and the virtual merge is clean. `show` lists the new descriptor and threat model under "Branch changes since approval" but prints no component-entry notice, because the added component's name matches the reviewed base component's name. It did not exist at `review.commit` and its threat model has never appeared in the brief. The same helper feeds merge output.

Keep a newly introduced component distinct from the reviewed component whose name it reuses, while preserving the intended treatment of a move that keeps the same component identity. Cover this case in both show and merge, with the notice remaining non-blocking.
