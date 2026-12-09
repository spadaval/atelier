---
schema: atelier.review
schema_version: 3
round: 2
commit: d1f504775d125553bf1b6b499e46f4060121c7e5
reviewers:
- thread:delegated-task:command%3Amcp%3A9c092c2c-b7f2-4941-9ca3-3c415780e075%3Adelegate-task%3A5c14a20a-17b1-406f-a908-8e705de317ba
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-09T02:45:00.397424197Z
---

## Summary

The three carried fixes hold, and round 1's deferred status finding (1-z48m.4) is fixed too. The Decisions table still promises that base authority prevents a branch from loosening its checks. The scratch probes disprove that guarantee; Finding 4 asks for the same exception already stated in the corrected component sections. The third Done when line explicitly includes Decisions.

I read the commits since 453f1c391, the carried findings and responses, the new watch edges and their actual readers, the dogfood case/exception tables, both skill sentences with their neighbours, and the four documents for claims invalidated by component selection. The new evals/skill difference is listed for both `skill` and `skill-reference`, explained truthfully in the test and Report, and agrees with `needs_evals` in `scripts/ci-jobs.sh`. The checks' narrow `paths` remain unchanged. The root config, workflow, CI router, version, changelog and reviewer role are unchanged, as required. The accepted evals-to-Rust gap remains recorded, not reopened.

Verification used this checkout's `target/debug/atelier` and TMPDIR=/home/supadava/.local/state/atelier-tmp, with all scratch repositories outside the checkout:

- `cargo nextest run -p atelier-cli --test dogfood_components --test scoped_checks --test affected -j 4`: 43 passed, including all seven dogfood tests.
- Four fresh component-standards scratch repositories exercise an in-place descriptor edit, a name-preserving move, a rename and a deletion. For each I checked explicit and forecast `affected`, approved-item `status`, `merge`, and the merge commit. The in-place branch's `false` check is ignored and the base check passes. The moved branch's `pwd; false` fails from payments/ and leaves main untouched; replacing it with a cwd recorder then passes from payments/, without a not-run notice. Renaming or deleting a component whose base check is `false` merges successfully and lists that old component as not run in every appropriate output and the merge commit. The rename runs the replacement check under billing-v2. Moves and renames after approval separately print the non-blocking standards notice; edits in place and deletions do not. The corrected component sections describe these results accurately.
- Scratch copies of the six real descriptors confirm each new edge: `scripts/ci-jobs.test.sh` and a desk descriptor edit select atelier-cli; the CLI manifest selects atelier-desk; both external documents and a skill-role edit select agent-factory-evals. I followed the inputs to `dogfood_components.rs`, `tests/dependencies.rs`, `harness/removed_tests.py`, `harness/replay_tests.py` and `harness/test_run.py`, rather than relying on descriptor comments.
- Installed `atelier 0.10.0` completes start, submit and review in a scratch repository with no descriptors or components key, and prints no component section. Both skill additions are conditional on facts absent there and name no new command; the untrue second implementer sentence is gone.
- `cargo fmt -- --check`, `cargo clippy --all-targets -j 4 -- -D warnings`, `target/debug/atelier check`, `git diff --check master...HEAD` and `git diff --check` pass. The three old empty-Why notices are unchanged.
- Forge CI on the reviewed head d1f504775 has no failed or pending checks; every reported check succeeded or was skipped.
- `./evals/agent-factory/test.sh target/debug/atelier`: exit 0, "All eval fixtures and harness tests pass", including the component-standards case's 11 tests. No model run was started.

I did not repeat the full workspace or browser suites: the fixes change descriptor inputs, their CLI proof and documentation, and the relevant runtime paths passed the targeted tests and scratch probes. I changed no implementation file.

## Finding 1: Important: Watch the inputs the new CLI integration test reads
Recommendation: fix now
Was: 1-z48m.1
Response: fixed in 2901d79278d4936ae20c2ee7123cb4514bddecdd
Now: fixed

The descriptor now watches every descriptor and `scripts/ci-jobs.test.sh`; the new descriptor-edit regression and updated CI case pass. The wider dependency audit also adds true edges for the Desk dependency test and the eval harness. The test and Report remove the obsolete ci-jobs-test exception and explain the opposite-direction evals/skill exceptions.

## Finding 2: Important: Do not promise a not-run notice for a component that keeps its name after a move
Recommendation: fix now
Was: 1-z48m.2
Response: fixed in e48a63c454c21c7ef6022586581a626152788751
Now: fixed

The product and design component sections now distinguish an edit in place, a name-preserving move and a deleted or renamed name. The four scratch probes confirm the selected command, cwd and reporting, including the separate post-approval notice. Finding 4 concerns a separate summary row left inconsistent with these corrected sections.

## Finding 3: Important: Qualify the skill's claim that descriptor edits cannot change this merge's checks
Recommendation: fix now
Was: 1-z48m.3
Response: fixed in 58faf928dee64a7be6d7d2639b1469468c66dc7e
Now: fixed

The blanket second sentence was removed. The remaining watch instruction does not restate base authority, and neither remaining skill addition sends an agent on 0.10.0 without components to an unavailable command or nonexistent brief section.

## Finding 4: Important: Qualify base authority in the current Decisions row too
Recommendation: fix now

`docs/design.md:2325` still says "The base tip's descriptors decide" and that this "keeps a branch from loosening its own checks". This is the same false guarantee the corrected product, design component section, README and skill now avoid. It matters in the design record that governs later implementations, and contradicts the third Done when line's requirement that Decisions accurately document the shipped feature.

The scratch rename gives base billing:tests `run = "false"`, then changes the branch descriptor to `name = "billing-v2"` and `run = "true"`. `affected` and `status` select billing-v2:tests; merge passes, names billing as not run, and records the same result in the merge commit. The name-preserving move likewise runs the branch's edited command at the new path. Qualify both cells of this decision to limit base authority to a component retained under the same name in the same directory, and acknowledge that new, moved or renamed components use merged-tree descriptors and a removed name's checks do not run. This requests documentation of the accepted semantics, with no change to them.
