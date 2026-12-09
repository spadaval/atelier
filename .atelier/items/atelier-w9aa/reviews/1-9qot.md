---
schema: atelier.review
schema_version: 3
round: 1
commit: 2bc03da1029cfbdbf3cec3bab78128eae214cac8
reviewers:
- thread:delegated-task:command%3Amcp%3Ac5172f23-aa7d-4614-8d99-d217b292b42b%3Adelegate-task%3Aa0e20278-1908-4ae0-a6e1-930bca529a07
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-09T03:48:36.767924950Z
---

## Summary

Complexity: medium. The release instructions join the CLI, the Desk, CI
pins and the symlinked skill, whose readers must agree during the rollout.
Value: high. The mission needs a release an upgrader can safely follow.
Risk of merging: medium. Incorrect release instructions reach other hosts,
but the changes and upgrade can be reverted without losing records.

I reviewed 2bc03da1029cfbdbf3cec3bab78128eae214cac8 independently. The
version-only diff is right: Cargo.lock changes exactly atelier-cli and
atelier-core to 0.11.0, atelier-desk remains 0.0.0, and the built CLI reports
0.11.0. A tree-wide search found no current version declaration left behind.

I compared the source changes under crates/ with v0.10.0, focusing on
the shared parser, skip parser, diff callers, merge selection and reporting,
component standards and views. The non-opted-in changes are all represented.
The three descriptor cases, the distinct rule for review standards, the
four outcomes, check identities and which features need the base's opt-in
agree with docs/product.md and the implementation.

Scratch repositories compared the installed 0.10.0 CLI and target/debug/atelier
for empty and whitespace-only run, whitespace-colliding and byte-identical
commands, all four new config keys, descriptor validation by check and the
hook, a hook installed by the old binary using the new binary through PATH,
failed-check output and bypasses, and hidden submodule updates. Further
flows covered descriptor rejection at merge without opting in, affected and
root paths/cwd with dormant component checks, post-approval submodule paths,
and zero configured checks. All fixtures are outside the checkout under
/home/supadava/.local/state/atelier-tmp/w9aa-review-*; the scripts and captured
results remain there.

The submodule change also reaches ancestor-CI reuse: merge.rs counts() calls
git::changed(), which now forces --ignore-submodules=none before testing
whether every changed path is a record. I verified that underlying diff on
a hidden pointer update, but did not run a forge-backed CI-reuse scenario.
The change-since-approval and records-only differences were exercised with
both binaries, not only inferred from their callers.

For the Desk, I traced read::open through Repo::open_committed to parse_config
and traced errors through server.rs. I also ran the warm Desk executable
against the invalid-config fixtures: /api/repos returned HTTP 200 with a
per-repository error, and the process stayed running. This executable reports
cd457fd9f as its build commit; the Desk and shared-parser source at that commit
is identical to the reviewed source. I did not build or run a 0.10.0 Desk.
The strict old shared parser supports its refusal of the new config keys.

The rollout order is sound after the wording corrections below. The old
installed hook successfully invoked the new descriptor validator without
setup. The skill's two changes work with the old binary during the pull and
install interval; they request no new command. The Desk and extension diffs
support no new component UI and no extension reinstall. Referring to the
v0.11.0 commit is appropriate for instructions read after release; this item
need not create the tag. I installed nothing, pushed no tag and did not merge.

Validation: cargo nextest run -p atelier-cli --test scoped_checks --test affected
--test hooks -j 4 passed all 62 tests. cargo metadata --locked --format-version 1,
cargo fmt -- --check, target/debug/atelier check and git diff --check passed.
I did not repeat clippy or the full workspace suite. The PR's checks were
finished with none failing at the reviewed head.

Advice to the lead: refusing the old empty and ambiguous commands is a real
compatibility break, even with components off. I would ship it in this minor
release with the explicit preflight already present and the compatibility
promise corrected below. Empty checks do nothing, and ambiguous identities
cannot safely select a failed check to bypass. This does not warrant a code
change in the release item or holding the release by itself.

## Finding 1: Important: Qualify the promise that existing configurations still read
Recommendation: fix now

CHANGELOG.md:22-25 promises that 0.11.0 reads a 0.10.0 repository's
configuration as it is, and that a person editing the config is what makes
it unreadable. An unchanged config with run = "" passes the installed
0.10.0 check/status/list and is refused by the new binary. The same holds
for whitespace-only run and the two whitespace-colliding commands. The
later bullet and upgrade preflight correctly describe this, but contradict
the introductory compatibility promise where a reader first looks.

Condition: replace the claim that configuration reads unchanged with
"It reads the existing records and uses the existing hooks. Before upgrading,
fix the legacy root-check configurations listed below." Keep the no-record-
format-change statement. Replace the following "A person editing" sentence
with "Using the new configuration keys makes a repository unreadable to an
older reader." Those exact changes remove the conflicting guarantee and
are verifiable in the diff alone.

## Finding 2: Important: Distinguish CLI exit codes from the Desk's repository error
Recommendation: fix now

CHANGELOG.md:26-30 says that check is among the 0.10.0 commands that refuse
new config keys with exit 2. CHANGELOG.md:43-48 says every 0.11.0 command and
the Desk refuse the newly invalid legacy configs with exit 2. Both versions'
check exits 1 and reports the unreadable config; status and list exit 2.
The new pre-commit hook also exits 1. The Desk cannot read that repository,
but it does not exit: /api/repos returns the error for that repository while
the server continues serving. The shared parser supports the refusal claim,
not the claimed process exit. The quoted parser messages themselves match.

Condition: in both passages, state that status and list exit 2, while check
reports the config problem and exits 1. Remove "every command" and any exit-2
claim about the Desk; give it its own sentence, "The Desk also cannot read the
repository and reports its error through the API." Keep the actual parser
messages. These are wording-only corrections whose diff is sufficient.

## Finding 3: Important: Remove the unconditional zero-check output promise
Recommendation: fix now

CHANGELOG.md:119-121 promises the quoted "0 merge checks ran (N skipped:
no matching files changed)" whenever nothing is selected. In an opted-in
scratch repository with no configured checks, an approved item's merge
instead says "Neither main's config.toml nor a component names a merge check,
so none ran." The quoted form describes a nonempty skipped list, not every
zero-selection merge. merge.rs still avoids a checkout in both cases.

Condition: remove the "and says" clause and its quoted output from this
sentence, leaving "When nothing is selected, merge checks nothing out."
The four check outcomes remain described below it. This exact deletion
preserves the useful guarantee without inventing a uniform output contract.
