# A plan

*Part of the `latest` workflow. What a mission's plan should let a reader
do: understand the intent, see the system that will result, and judge
whether the work can show it.*

Write it in reading order, for a reviewer who was not in the conversation.

1. **Mission** (`mission.md`): Why, with whose direction and when; the
   Outcome; Success criteria that each name the check that would show
   them; Scope; and Authority, naming the steps a revert cannot undo, which are
   the only ones that wait for the human.
2. **Current system**: what happens today and what explains it. Mark
   observations and inferences differently.
3. **Proposed system**: how it works, in the present tense, with concrete
   scenarios. Include deliberate omissions: what is left out, the
   assumption behind it, and when that would stop holding. Say why the
   strongest rejected alternative lost.
4. **Transition**: how to get there, what it costs, what could go wrong,
   and how the assembled result will be verified. The first items get
   checkable Ready for review lines; later ones get a Goal and what they
   owe the Outcome, and the lead details them as earlier work lands.

Keep **constraints** (what must hold), **decisions** (what was settled, by
whom) and **hypotheses** (what might be true) apart. "A cache might help"
is a reason to measure, not a requirement.

Put contracts other items rely on in `architecture.md` and settled forks in
`decisions.md`, so each fact has one home. A small mission may need only
`mission.md`.
