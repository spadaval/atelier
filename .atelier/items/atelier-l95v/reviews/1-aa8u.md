---
schema: atelier.review
schema_version: 3
round: 1
commit: 750c454aa11a6657639e8edf3e41209bf1714b15
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3Abe6c4faf-12ef-4634-b593-b9018f016c4e
model: claude-fable-5-2
verdict: conditional
created_at: 2026-12-04T06:59:27.959122884Z
---

## Summary

Size of the whole change:

- **Complexity: medium.** No code changes, but five documents, six skill
  files and two new eval cases must each agree with four items' worth of
  shipped behaviour.
- **Value: high.** The mission's Outcome names aligned docs, skill and evals,
  and every agent on a host reads this skill.
- **Risk of merging it: medium.** The skill reaches every repository on a
  host. A wrong instruction shows as a refusal and one commit undoes it. On a
  host whose installed binary is older than 0.9.0 the skill will name
  `respond`, `publish` and `prune` before they exist. That is the mission's
  rollout order, which its Success criteria already give the lead.

The value is worth the cost. No `Shrink:` or `Reject:`.

What I checked, and how:

- Built `target/debug/atelier` (0.9.0) from this branch with `cargo build
  --locked -p atelier-cli` and used it for everything below. The installed
  binary is 0.8.0 and has none of the new commands.
- Read the item, the mission's `mission.md`, `architecture.md`,
  `decisions.md` and `notes.md`, and the whole diff from `origin/master`.
- Read each claim in `docs/product.md`, `docs/design.md`,
  `docs/product/agent-factory.md`, `AGENTS.md` and `README.md` against
  `crates/atelier-cli/src/{main,publish,prune,respond,merge,commands,cleanup,submission}.rs`
  and `crates/atelier-core/src/{plan,say}.rs` and `model/mission.rs`. These
  hold: the one-shot commands (`lead`, `set`, `drop`, `close <item>
  '<result>'`) and the refusal of `close <mission>`; `--resume`; the private
  worktree under the Git directory with its ownership record and lock; the
  protected paths, the ignored-file guard and landing evidence in `prune`;
  the pile-up line at 20 branches or 10 worktrees naming `atelier prune`; CI
  reuse over `.atelier/items/` and `.atelier/missions/` only; no workflow
  wait on a record-only merge; `--fixed` defaulting to HEAD; `--mission` on
  a backlog branch; `## Plan responses`; the mission's stored `created_at`;
  and the deletion guard, which `rounds.rs` shows a skip does not pass. The
  counts in the revised decision rows match `decisions.md`.
- Drove the binary in scratch repositories built from the new
  `advisory-plan` setup: merged the plan after answering, saw the merge
  print both verdicts, the fixed count and the decline; ran `atelier lead`
  in the base's checkout and got the `atelier publish lead` line; ran that
  and saw the private checkout removed; ran bare `atelier publish` on
  backlog branches (Findings 1 and 4).
- `./evals/agent-factory/test.sh target/debug/atelier`: 598 tests over the
  harness and 47 cases, 4 skipped, as the Report says. It passes with
  `TMPDIR` outside `~/.cache`; see Finding 3 for my first run. `target/debug/atelier
  check` exited 0 on 305 items and 20 missions before I filed atelier-nk2b.
  `cargo fmt -- --check` and `git diff --check` exited 0. CI's `evals` job
  passed on pull request 333.
- `roles/reviewer.md` is unchanged. The skill's net size fell by two lines.

What I could not check: I did not run `cargo clippy`, since no Rust file
changed. No live model run was made, so nothing here shows how agents act on
the reworded skill; the mission puts paid evals out of reach. I did not
check the Desk's documents, which are atelier-0c7j's.

The Report's follow-up names two stale help strings and files no item. I
filed atelier-nk2b on this branch for them and for a third: after a planner
answers a plan finding, `respond` prints "run `atelier submit` and `atelier
merge`", which asks for a review round the merge no longer needs.

Not filed as findings: `docs/product/agent-factory.md` now carries two
paragraphs of command-level behaviour that `docs/product.md` also holds, and
`SKILL.md` gained a sentence for planners that `roles/planner.md` repeats.
Both are accurate.

## Finding 1: Important: `roles/lead.md` sends a lead's notes to `atelier publish`, which refuses them uncommitted
Recommendation: fix now

`skills/agent-factory/roles/lead.md` lines 14 to 18 now say: "For notes,
several edits, or a mission's closing Result, write them together on a
backlog branch and run `atelier publish`." The line it replaces said to
commit first, and named `notes.md`, `architecture.md` and `decisions.md`.

Bare `publish` commits only records by itself: `item.md`, `mission.md` and
review files (`batch_paths` in `crates/atelier-cli/src/publish.rs`, with
`records::is_record`). Any other file under `.atelier/` must be staged or
committed already. In a scratch repository, on `backlog/notes` with a new
`.atelier/missions/count-f1le/notes.md`:

```
$ atelier publish
atelier: commit, stage explicitly, or move unrelated change .atelier/missions/count-f1le/notes.md before publishing
Resume with `atelier publish --resume backlog/notes`.
```

It exits 2. After `git add` and `git commit` the same command merged. A
lead's notes are the commonest reason a lead opens a backlog branch, and
`architecture.md` and `decisions.md` are refused the same way, so a lead
following the file meets this refusal in normal use.

The one outcome I will accept: `roles/lead.md` says that `notes.md`,
`architecture.md` and `decisions.md` are committed with Git before `atelier
publish` runs, and no longer says `atelier publish` alone lands notes. The
diff of `roles/lead.md` shows it.

## Finding 2: Important: `roles/implementer.md` drops the wording that `2026-11-19-say-no.md` measured
Recommendation: fix now

The item asks the skill to reflect `atelier respond`. The Findings section
of `skills/agent-factory/roles/implementer.md` (lines 16 to 29) does that,
and also rewrites the judgment around it. Gone from the text on
`origin/master`:

- "You pass no rule on your own work. A fix-now finding blocks the merge,
  and you do not ignore it." `docs/product.md` line 592 and `docs/design.md`
  line 371 still state the rule, and this file was where an implementer
  read it.
- In exit 3: "such as a rare case whose fix is larger than the change, do
  not build it and do not rebut it", and that "`merge` holds the item until
  the lead rules: it has the finding built, or merges without it". The new
  text is "If the finding is real and too costly for the item".
- In exit 1: "fix the underlying invariant and check sibling code paths —
  do not point-patch only the single cited repro case" became "check the
  underlying invariant and the sibling paths that rely on it".

The first two came in with `af618c727` (atelier-hlsw), and are the skill
text that `evals/agent-factory/results/2026-11-19-say-no.md` compared: Opus
implementers built the finding not worth building in 6 of 10 runs without
it and 0 of 10 with it, and Sol stopped rebutting it. The decision row in
`docs/design.md` that begins "An implementer may answer a fix-now finding
`not built: <reason>`" rests on that run. `docs/product/agent-factory.md`
section 6 asks that a change to the skill be shown to improve behaviour;
this rewording has no run behind it and removes text that has one. The
third bullet has no such run that I found, but it turns an instruction to
fix into one to check.

The one outcome I will accept: the Findings section holds again, in the
words `origin/master` has, (a) the two sentences "You pass no rule on your
own work. A fix-now finding blocks the merge, and you do not ignore it.",
(b) exit 1's "fix the underlying invariant and check sibling code paths —
do not point-patch only the single cited repro case", and (c) exit 3's
"such as a rare case whose fix is larger than the change, do not build it
and do not rebut it" and its statement that `merge` holds the item until
the lead rules. `atelier respond` stays as the way each answer is written.
The diff of `roles/implementer.md` against `origin/master` shows it.

## Finding 3: Useful: the `publish-prune` fixture fails when `TMPDIR` is under `~/.cache` or `~/.t3/worktrees`
Recommendation: defer

`evals/agent-factory/scenarios/publish-prune/test_grade.py` makes its work
directory with `tempfile.mkdtemp`, and `prune` protects every checkout under
the caller's `~/.cache` and `~/.t3/worktrees` (`protected` in
`crates/atelier-cli/src/prune.rs`). My first run of `test.sh` had
`TMPDIR=$HOME/.cache/atelier-review-tmp`, since `/tmp` is a small tmpfs on
this host, and `test_publish_then_preview_then_apply` failed:

```
AssertionError: 'Would remove worktree …/old-review.' not found in '…Keep worktree …/old-review: protected checkout location.…'
```

The other 597 tests passed. With `TMPDIR` under `$HOME` and outside
`~/.cache` all three of the case's tests pass, and CI passes. The fixture
could give the binary a `HOME` inside its work directory, so the result does
not depend on where the temporary directory is. A live run is not affected:
`run.py` refuses a work root inside `$HOME`.

## Finding 4: Useful: nothing says bare `publish` wants a Scope on a new item, which `check` does not
Recommendation: defer

`unfinished_item` in `crates/atelier-cli/src/publish.rs` refuses a backlog
branch that adds an item whose `Done when` or `Scope` section is empty.
`atelier check` requires Goal and Done when only, and 102 of this
repository's 305 items have no Scope. In a scratch repository a new item
with a Goal and a Done when line passed `check` and then:

```
$ atelier publish
Write the Scope section in .atelier/items/count-nxgx/item.md before publishing the new item.
```

`docs/design.md` (Publishing and pruning) says only "An incomplete new
item", and the `publish` row of `docs/product.md` says nothing. In
`procedures/garden.md` the `Garden proposals` item is given a Goal and no
Scope before "Run `atelier publish` on the proposals branch", so a gardener
meets the refusal there. The message says what to write, so the cost is one
failed command. The two documents should name the two sections, and
`garden.md` should give that item a Scope.
