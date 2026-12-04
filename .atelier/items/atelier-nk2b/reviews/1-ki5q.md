---
schema: atelier.review
schema_version: 3
round: 1
commit: 4cefafe37fe8f0969f0f235ad43305471c0c4783
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3Ab167304b-17fe-4d33-90bc-6813dd546930
model: claude-fable-5-2
verdict: conditional
created_at: 2026-12-04T07:28:11.422094149Z
---

## Summary

Size of the whole change:

- **Complexity: low.** Two help comments, one enum variant split in two, and
  one function moved so `respond` can share it. No new state.
- **Value: medium.** Every thread that writes a record on a mission's or a
  backlog branch reads these lines, and the old one named `atelier submit`
  where it is no longer needed.
- **Risk of merging it: low.** It changes printed text only. A wrong line
  shows at once and one commit undoes it.

The value is worth the cost. No `Shrink:` or `Reject:`.

What I checked, and how:

- Built `target/debug/atelier` (0.9.0) from this branch at `4cefafe37` and
  used it for everything below. The installed binary is 0.8.0.
- Read the item and the whole diff from `origin/master`, and
  `crates/atelier-cli/src/publish.rs` to confirm that bare `atelier publish`
  commits uncommitted records before it merges.
- Done when 1 and 2: read `atelier --help`, `atelier submit --help` and
  `atelier start --help` from the binary. None says split rounds refuse a
  submission, and none calls `start` the only command that makes a branch.
  No doc or skill file quotes the old lines.
- Done when 3, in a scratch repository with no forge:
  - On a mission's branch, `new`, `set` and `respond` print "After
    committing, run `atelier status` to see what the plan needs next." I ran
    `status` in each state. It named `atelier submit` before the reviews,
    the two `atelier respond` forms while a finding was open, and `Then:
    atelier merge` once the answer was committed. The line names `status`
    and not the command itself. I count that as meeting the Done when line,
    because the right command depends on the review state and `status`
    gives it in one step.
  - On a backlog branch, `set`, `new` and `respond` end with `Then: atelier
    publish`. I ran `atelier publish` with the write uncommitted each time.
    It committed and merged the `set`. It refused the `new` until the Done
    when section was written. It merged an amendment's answer after
    `respond --declined`.
- Done when 4: the new and changed tests read each line from the binary:
  both help views, the mission line after `new` and `respond`, `status`
  offering `atelier merge`, the backlog line after each record command and
  after `respond`, and the line a skipped rule prints.
- `cargo fmt -- --check` and `cargo clippy --all-targets --locked -- -D
  warnings` passed. `cargo nextest run --locked -p atelier-core -p
  atelier-cli` passed, 484 of 484 with 1 skipped, with `TMPDIR` outside
  `~/.cache`. My first run, with `TMPDIR` under `~/.cache`, failed
  `publish::failed_commit_replays_the_command_in_its_private_worktree`. That
  is atelier-gl2y, which this change does not touch. `target/debug/atelier
  check` exited 0. CI's `test` job passed on `4cefafe37`.

What I could not check: the lines with a forge configured. The text does not
depend on one.

## Finding 1: Important: `submit`'s help calls a required amendment review optional
Recommendation: fix now

The new summary of `submit` (`crates/atelier-cli/src/main.rs:191`), which
`atelier --help` also prints, reads "Submit an item for review or share a
committed backlog or mission branch. Further rounds of plan review are
optional." On a backlog branch the only plan review is of an amendment to an
agreed plan, and that one is required. `docs/product.md:131` says an
amendment needs "One completed independent verdict", and the binary numbers
that review as a further round.

I ran it. On `backlog/amend` I changed an agreed mission's Outcome and ran
`atelier publish`. It refused with "1 more independent review needed. Run
`atelier submit` here for reviewer instructions." `atelier submit` then said
"for round 2 of plan review".

The harm is one refused command, and the refusal says what to do. It is
still a rule the help states wrongly, in the item whose job is to remove
those.

Accepted outcome: the summary line says that rounds after a new plan's first
are optional and that an amendment of an agreed plan needs one independent
verdict, and `help_describes_branch_claims_and_optional_plan_review_rounds`
in `crates/atelier-cli/tests/planning.rs` reads the new wording from both
`atelier --help` and `atelier submit --help`.

## Finding 2: Useful: A record write on a branch the convention does not name now says nothing of how it reaches the base
Recommendation: defer

`guidance_for` (`crates/atelier-core/src/plan.rs:378`) falls back to
`Guidance::Own`, where the old code fell back to `Guidance::Branch`. The
fallback is every branch that is no item's, mission's or backlog branch,
such as the `t3/<name>` branch a T3 Code thread starts on. The Report does
not mention this change. `tests/views.rs` and `tests/deferred.rs` now pin
the shorter output.

I ran `atelier set demo-ab12 --priority low` and `atelier lead <mission>` on
branch `t3/some-thread`. Each wrote the record and printed only `Then: git
add ... && git commit ...`. After that commit `atelier status` says the
branch "is no item's", `atelier merge` says it "runs on an item's branch",
and `atelier publish` says "publish needs a backlog branch or a record
command". The change sits on a branch nothing merges, and a thread that ran
`lead` believes it leads the mission.

The gap is older than this change. The old line there named `atelier
submit` and `atelier merge`, which are both refused on such a branch. It did
say "It counts once it is committed and its branch is merged", and that
sentence is now gone. A fix belongs with a decision on what such a branch
should do, for example the same `atelier publish <command>` line the base's
checkout prints.

## Finding 3: Useful: Four other lines still give the commit, `submit` and `merge` sequence for a backlog branch
Recommendation: defer

After this change the binary gives two sequences for one branch.
`atelier start --backlog <slug>` prints "commit them with Git, then run
`atelier submit` and `atelier merge` here"
(`crates/atelier-cli/src/output.rs:479`), and the next command's output ends
`Then: atelier publish`. The plan reviewer's filing line
(`output.rs:1395`) and the two lines for dropping a started item's base copy
(`output.rs:88` and `output.rs:1772`) give the old sequence too.

The old sequence still works, so none of these is wrong. `output.rs` is
outside this item's Scope.
