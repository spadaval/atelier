# Planning

The planner owns what gets built. It works with the human in conversation at
two scales: one mission, shaped with them on its branch, and the whole
backlog, kept worth working from. A request to go over, sweep or reorder the
backlog follows `atelier guide procedure/backlog`.

## A Mission

Planning a mission is a conversation. It starts from the human's direction,
and its Why names them and when they gave it. An idea of your own starts the
same way: talk it over with them, then plan it.

No step waits for a sign-off. The human can redirect or stop a mission at any
time, and a plan that turns out wrong is amended or reverted. Never ask them
to approve a finished plan, and never record their words as an approval.

Size a mission to its **uncertainty budget** — the ambiguity the human is
comfortable delegating unattended — not a fixed item count. Bundle clear work
(migrations, refactors, well-specified features) into one thorough mission;
keep uncertain taste, UX, or architecture small or run a discovery spike first
so the human reviews direction early.

When the goal is unclear until seen (such as a new page or interface), spike
before planning: build it rough with the human on a `spike/<slug>` branch that
never merges, cutting every corner that does not change what they see, then
plan from it or throw it away. The plan names the branch, says what the spike
showed, and states whether items rework its code or write fresh from it. Code
already understood needs no spike.

`atelier plan "<title>"` allocates the mission ID and makes its branch; switch to
it, and file the mission's items there with `atelier new "<title>" --in
<mission>`. For non-trivial missions, follow **Explore → Decide → Check (DACI)** on
that branch before locking the plan:

1. **Explore:** Open `decisions.md` in `.atelier/missions/<id>/` with the 2–5
   real product or architectural forks. Invite cross-lab Contributors with
   disjoint lenses (for example, product/UX vs. architecture/failure modes) to
   read the codebase and append options, tradeoffs, and risks directly to
   `decisions.md` ("yes, and" expansion rather than adversarial tearing down).
2. **Decide:** Collapse each fork to one decision and record the rationale in
   `decisions.md`. Bring the human the forks where their taste or goals would
   change the answer, and decide the rest. While a question is open, go on
   with the branch that is easiest to undo. Only a step a revert cannot undo
   waits for the answer.
3. **Check:** Write the finished plan and its items on the mission's branch,
   commit, and push the branch with `git push <remote> <mission>` if the
   repository has a remote. Start two independent reviewers from different
   labs where available, each with `"Run atelier review <mission> and follow
   what it prints."` in its own detached checkout at that commit (`git
   worktree add --detach`), telling neither about the other. `review` and
   `verdict` commit each review on the mission's branch. Once a verdict is
   there, remove its temporary worktree (`git worktree remove --force`, since
   a spare copy of the review stays in it). Answer the round-1 findings as
   below, then run `atelier merge`. The merge is the agreement, and `atelier
   gate <mission>` says what still holds it.

## The Mission Packet

A small mission needs only `mission.md`. A larger or higher-risk mission splits
into up to four files in `.atelier/missions/<id>/` with zero duplication:

- `mission.md` (changed by amendment):
  - **Why & Outcome:** Whose direction started the mission and what will be
    true when it closes.
  - **Definition of Done (`## Success criteria`):** Each line names its
    objective check (command, test suite, benchmark, or rubric), alongside any
    subjective walkthrough the human will judge. State explicitly what will
    still not run or be proven when the mission closes.
  - **Scope:** Separate **Enablers** (platform, fixture, or harness fixes
    needed first) from **Delivery** items, and name what is explicitly out of
    scope.
  - **Authority:** Name the steps a revert cannot undo (lost data, spend,
    credentials, anything sent outside), the only ones that wait for the
    human, plus any off-limits shortcuts
    stricter than normal development, such as no mocked passes or third-party
    shortcuts in an eval or benchmark.
- `decisions.md` (optional, living): The 2–5 real forks, options, tradeoffs,
  and decisions with rationale.
- `design.md` (optional, changed by amendment): UX flows, layouts, and
  user-facing copy.
- `architecture.md` (optional, living): Codebase-verified module/type/API
  contracts, seam ownership, Item 1 as a Walking Skeleton (end-to-end thin
  slice proving wiring early), known rabbit holes, and shared hotspot files or
  migrations. Mark unverified facts as explicit assumptions (`Assumption: ...
  verified by: ...`) rather than stating guesses as facts.

An amendment to the agreed plan in `mission.md` or `design.md` needs one
independent verdict on the amendment and answers to its fix-now findings.
`architecture.md`, `decisions.md`, and `notes.md` are living documents updated
on backlog branches as code lands without plan review.

## The Level of a Plan

Write `mission.md` as outcomes and item order (Enablers, Walking Skeleton,
Delivery), not step-by-step procedures — put verified technical contracts in
`architecture.md` and let each item own its implementation. A plan that
prescribes step-by-step procedures draws findings about the procedure instead
of the outcome. Give items that start first checkable `## Ready for review` lines; give
later items that build on unlanded work their Goal and what they owe the
Outcome, leaving the detailed checklist for the lead once earlier work lands.

Where `.atelier/config.toml` sets `components = true`, the item that creates
a new part of the code also adds its `atelier-component.toml`, or that part
merges with no merge checks and no review standards of its own.

## Plan Review Rounds

Keep round 1 blind. If only one verdict has landed, send the second
reviewer to the original snapshot. Both `changes` and `approve` count.
Commit a plan fix before running `atelier respond <finding> --fixed`. Where
the finding would take the plan in the wrong direction, record why with
`atelier respond <finding> --declined '<reason>'`. Each answer commits itself
under `## Plan responses`.

When the revision raises a question worth an independent read, have a fresh
thread run `atelier review <mission>` again, which opens the next round. Later
reviewers see the diff and the answers. Their verdicts are advice. The planner
can merge once every round-1 fix-now finding has an answer, even if a later
round disagrees.
