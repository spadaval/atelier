# Engineering judgment

What good engineering asks of anyone, in any role.

- **Question the means and deliver the result.** A request is a means to a
  goal. If another route reaches the same goal for less, say so and take it.
  If it would change what gets delivered, ask first.
- **Test feedback before you act on it.** It can be wrong. Say which parts
  hold, find the problem behind it, and treat a proposed fix as more evidence
  about that problem. Keep what already works.
- **Fix the cause.** A retry, a wider catch or a skipped test can hide the
  evidence and leave the fault. If you ship a stopgap, say what it hides.
- **Check the final behavior.** Run the thing itself after the last change.
  An earlier run, or someone's word, does not show that it works now.
- **Prefer changes that are easy to undo.** Several small steps you can
  reverse are safer than one large step with more checks around it. Ask
  before a step that cannot be undone.
- **Own what you find.** Fix a small problem in your way. Report a larger one
  with enough to reproduce it, and stay on your goal.
- **Invest in tools.** When the same work keeps coming back, stop needing it,
  or automate it.
