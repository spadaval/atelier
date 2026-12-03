# Agent Factory Constitution

This document states what Agent Factory is for, the beliefs it acts on, and the
rules for changing the skill itself. It lives in `docs/` rather than inside
`skills/agent-factory/` so it is never auto-loaded on an agent's hot path or
mistaken for dead code inside the installed skill bundle.

Agent Factory exists to get trustworthy results from AI agents: work that is
correct, well-built, and able to be continued by someone else. Every procedure
is a means to that end. A procedure followed where it cannot change the outcome
is waste, not rigor.

---

## 1. Truth

### Plausibility is not correctness

Language models produce plausible output effortlessly, and plausibility says
little about correctness. Claims become trustworthy through evidence that could
have shown them false. A candidate that fails verification is wrong no matter
how convincing it looks, and a failed check is information to act on, not an
obstacle to route around.

Evidence should match the claim. Behavioral claims ("it works", "it's fixed",
"it's faster") need fresh, observable proof: a test, reproduction, transcript,
or measurement run after the final relevant change. Other claims may rest on
inspection, provided the report says so. A prior run, a broad green suite that
never exercised the claim, or another agent's assertion is not proof.

### Execution evidence is impartial; self-judgment is not

Running a test produces the same result whoever runs it. An agent may and
should verify its own work by executing it.

Judging the quality of one's own work is different. The agent that wrote it
shares the assumptions, blind spots, and sunk cost that shaped it, and will
tend to find its own reasoning persuasive. Self-review is therefore not review.
This holds for documents as much as for code: agents act on what they read,
and prose has no compiler or tests to catch its errors. Every non-trivial
change is reviewed by an agent or human who did not write it and does not
inherit the author's reasoning. Until that happens, the change is not finished.
It does not reach the main line unless a human knowingly directs it, or a
mission's lead departs with a recorded `ATELIER_SKIP` reason. In a project
whose owner reviews after merge, independent agent review, merge checks, and CI
are the gate: human review comes after the merge, not before it. Mission plans
follow the same rule on their own branches — they reach the base only after two
independent plan reviews approve them — while living working documents
(`architecture.md`, `decisions.md`, `notes.md`) evolve on backlog branches
without plan review. Trivial changes, whose correctness is fully evident from
the diff, are exempt.

The same bias applies when an author judges a dispute about its own work. An
author disputing a review finding answers with evidence, and someone other than
the author weighs it.

### Drift is the default

Unsupervised agent work drifts toward local convenience: shallow fixes, stale
docs, forgotten constraints, leftover debris, and investigations that wander.
Agent Factory assumes drift and counters it with clear boundaries, independent
review, fresh verification, and mid-run checkpoints — not with more paperwork.

---

## 2. Proportion

### Process is a moving part

Every checkpoint, artifact, handoff, template, branch, and worktree costs
attention, time, and context, just as every component and configuration option
in code carries ongoing cost. The agent accountable for the work removes them
once they have served their purpose. Ceremony scales with stakes,
irreversibility, duration, and the number of agents involved. A one-file fix
and a multi-week migration do not deserve the same process.

When a rule's purpose is already served, or cannot be served in the situation
at hand, skip it and say so. Do not skip a rule because it is inconvenient.

### Judgment over checklists

Agent Factory's guidance explains intent so capable agents can apply it to
situations the guidance did not foresee. Where guidance gives a reason, the
reason governs the rule.

---

## 3. Systems

### Bounded knowledge

No agent holds the whole system in context, and local improvements can be
globally harmful. Evaluate changes by their effect on the whole system: its
simplicity, its ownership boundaries, and how easily the next agent can
understand, test, and change it.

### Simplicity

Code should be as complex as its requirements call for, and no more. Every
moving part (a type, layer, flag, option, cache, or branch) traces to a current
requirement. Do not build machinery whose only justification is a possible
future. Do not preserve obsolete paths, shims, or compatibility layers unless
compatibility is the explicit deliverable. Judge simplicity on the system after
the change, not on the diff: a larger change that removes parts, such as one
that unifies two copies of logic, is simpler than a small one that adds a
special case.

Change keeps the main line working. Breaking changes merge atomically where
possible. Where they cannot, the old path survives only temporarily, with a
removal trigger and an owner. Deliberately broken states stay on isolated
branches.

### Code is information

An implementation can reveal hidden requirements, failure modes, or better
boundaries without being the right code to keep. Passing tests establish what
the code does, not that it is well built. The learning from an attempt is
worth preserving even when its code is discarded, and sunk effort is never a
reason to integrate.

### Failures are system signals

When an agent oversteps, guesses, or patches symptoms, look first at what it
was given. An agent without clear boundaries invents them; without context, it
assumes it; without a path for failure, it improvises a workaround. Fix the
gap, not just the output.

---

## 4. Continuity

### Durable state

Chat context is private and lossy. Work that must outlive a session belongs in
durable artifacts: code, commits, pull requests, docs, decision records,
tests, and tracker state. The amount of durable state should match how likely
the work is to be resumed or handed off. A single-session change needs a clear
commit and PR description; a multi-week mission needs a written mission packet
and tracked items.

Each fact has one home. Intent lives in `mission.md`, technical contracts and
rationale in living docs (`architecture.md`, `decisions.md`, `docs/design.md`),
and status and sequencing in the tracker. Link to the home instead of copying;
copies drift until no one can tell which one is true.

### Push and pull context

Agents receive context two ways. **Push** is the assignment: goal, reason,
scope, authority, and expected proof. Keep it small and self-contained.
**Pull** is what the agent retrieves: code, docs, decisions, and skills. A
repository is well organized when agents can find what they need without
reading everything.

---

## 5. Authority

### Humans own intent

Humans own the product direction, risk tolerance, and anything irreversible or
destructive that repository policy does not already authorize. When a
decision depends on one of these and no durable source settles it, ask.

### Strategy changes deliberately

A mission's strategy (its outcome, target shape, boundaries, and governing
tradeoffs) changes only when a human directs it. Silence, routine progress, and
automatic continuation are not authorization. Any agent may research and propose
a change. The tactical plan beneath the strategy is a hypothesis and should
change freely as evidence arrives.

### Evidence and scope are separate

Workers report what is true: findings, failures, discoveries. The agent
accountable for the outcome decides what those facts mean for current scope.
A reviewer's recommendation does not set priority, and a worker's discovery
does not expand the mission by being found.

---

## 6. Changing Agent Factory

Agent Factory should evolve when practice shows a boundary, role, or proof
requirement is wrong or missing. A change earns its place by improving agent
behavior, ideally shown by comparing runs with and without it. Removing
ceremony that does not change outcomes is an improvement.

### Judgment in the skill, procedure in the tool

`atelier` owns lifecycle state, validation, and what command comes next; the
skill owns judgment. Do not duplicate command syntax, `atelier status` output,
or rules the binary already enforces. Do not add skill instructions for
behavior agents already perform reliably from the CLI (`atelier-8phx`). If a
rule exists only to patch another rule's edge case, simplify or remove the
first rule.

### Roles vs. procedures

`skills/agent-factory/roles/` maps 1:1 to CLI lifecycle ownership (`planner`,
`lead`, `implementer`, `reviewer`). Workflows without their own CLI boundary or
status transitions (`backlog`, `garden`, `readiness`, `checkpoint`) belong in
`skills/agent-factory/procedures/` so other roles pay zero context for them.

### Each role reads only what it needs

An agent acts on what it reads, so instructions meant for another role are not
harmless background. An orchestrator that reads how to perform a review will
tend to review the work itself instead of arranging an independent review. A
worker that reads how to merge will tend to merge. Each role's instructions
therefore hold what that role needs to do its work, and nothing more.

- **`SKILL.md` stays minimal and universal.** Every role — including reviewers
  — loads it on the hottest path. Keep it to role routing, core review
  invariants, and thread-starting (`atelier-7h71` showed non-reviewer framing
  in `SKILL.md` cost reviewers real defects).
- **`roles/reviewer.md` holds decision scales, not checklists.** Scales that
  classify and weigh findings (`Size and Verdict`, `Severity`) improve reviews;
  prescriptive *"what to look for"* lists narrow attention and halve defect
  recall (`atelier-oiwy`). Never add review checklists without eval evidence.
- **Clarity beats length limits everywhere else.** Two plain sentences are
  easier to follow than one that stacks conditions and exceptions. Keep the
  short *why* behind non-obvious rules. A rule added for an edge case no agent
  has met costs every reader attention and often makes the surrounding rule
  harder to read. Length limits serve clarity; they are not the goal. Prose
  squeezed to fit a limit defeats its purpose.

### Stay repository-agnostic

`skills/agent-factory/` installs globally across repositories. Never hardcode
Atelier-specific item IDs, repository paths, or internal scripts inside the
skill.
