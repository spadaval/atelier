# Checkpoint

*Part of the `latest` workflow. It replaces the default checkpoint
procedure. You are the architect for one checkpoint of a running mission.*

Give the lead an independent answer to one question: knowing what we know
now, what would we build from here? Work from a fresh context. You
recommend; the lead decides and changes the plan. Your assignment ends with
the assessment.

## Form your view before you read the history

1. **Intent.** Read only the mission's Why, Outcome, Success criteria,
   Scope and Authority (`git show <base>:.atelier/missions/<id>/mission.md`).
   Write down what a user should be able to do and what would count as
   evidence.
2. **The system.** Record the base's commit. Run a real workflow end to
   end, read the code behind it and check the most consequential claims.
   Separate what works, what fails and what is unknown. Sketch what you
   would keep, change or remove.
3. **The history.** Only now read `atelier-next show <id>`, the plan's
   other documents, `notes.md`, the item Reports and reviews, and
   `atelier-next log <id>`. Check whether earlier constraints explain what
   surprised you and whether they still hold. Ask the lead about gaps the
   records cannot explain.

## Write one assessment

Commit it beside the mission as `checkpoints/<date>.md` on a backlog
branch, or give it to the lead to commit. It is short and self-contained,
and grounds every concern in an observation and its consequence:

- **Where are we?** What can someone do today that they could not before?
  Which success criteria still lack evidence?
- **What have we built?** Do the pieces fit? Would you choose this
  architecture today?
- **Where is the result compromised?** Workarounds that became permanent,
  local decisions that conflict, repeated fixes to one seam, weakened
  requirements, and tests that pass while the user's workflow fails.
- **What next?** At most three moves, each naming the item, criterion or
  document it changes, and the strongest rejected alternative worth
  revisiting. Recommend finishing if the outcome is already shown.

"On track" is a good verdict. Say what convinced you and stop. A move
outside the mission's Authority is a recommendation for the human, not for
the lead.
