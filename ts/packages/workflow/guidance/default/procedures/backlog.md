# Backlog

The planner's pass over a repository's whole backlog, or one area of it (a
mission, a label or a set of items, with the items that could duplicate,
block or belong with it). Run it when the human asks, when a mission closes, and
on an area before planning a mission there. You drop what you can prove is
stale, decide the rest, and tell them what you changed.

## Reading

Read the open items and missions (`atelier list`, `atelier show <id>`) with
their missions' documents, and the deferred findings of done items (`atelier
list --deferred`). Check first what most often moves: items waiting on a
condition that may now hold, and items naming code, commands or decisions.
Cheaper agents may do bulk reading; check each claim yourself before acting.

## Dropping on Proof

Run `atelier drop <id> --reason "<proof>"` yourself once you can show,
against the item's Goal and each unticked line of its checklist (`Ready for
review`, or `Done when` in older items), that nothing is left to do:

- **The need is gone.** The feature or rule it serves was removed; name the
  commit.
- **It is already there.** A test on the installed binary shows the
  behaviour, or a named commit did it.
- **Another item covers it.** Name the item that holds all that remains.

A search that finds nothing the item names shows only that its wording is
old. Trace what replaced that code and test the outcome there. If the work is
still wanted, rewrite the item against today's code; if part is done, keep
the rest; if you cannot tell, keep it and say so in the report.

You may also make record fixes evident from the records alone, such as a
missing label, a link both items' text already states, or a format fix
`atelier check` asks for that keeps the wording, and clear a blocker that
names a dropped item. A pass's drops and fixes go on one branch: make it with
`atelier start --backlog <slug>` and switch to it. `drop`, `set` and `new` commit
their own change there. Run `atelier publish` once the batch is ready.
For a single drop, `atelier publish drop <id> --reason '<proof>'` lands it
from the current checkout.

## Decide, Then Tell the Human

Reorder, reprioritize, rewrite, file and drop on your own judgment, and give
the reason in the record. Each of these is a commit the human can revert.

A started item, and an item in a mission another thread leads, are left to
their owners; tell them what you found. An item the human asked for or set
aside themselves stays unless the proof above holds: talk to them about it.
Forming a mission is a conversation with them
(`atelier guide procedure/planning`).

Label an item `needs-human` only when its next step is one a revert cannot
undo (lost data, money spent, credentials, anything sent outside), or one
only a person can do, such as testing on their phone, or when the human has
set it aside until they say otherwise. Say in its Goal which it is, and what
you recommend. Anything else labelled so is a decision nobody took: take it,
write it in the item, and remove the label with `atelier set`.

## Report

End with a report in the order of the pass:

1. Open items and missions, before and after.
2. What was dropped, by kind, each with its proof.
3. What changed on kept items: rewrites, record fixes, cleared blockers.
4. What you decided, with the calls the human is most likely to disagree with
   first, each with the commit to revert.
5. A suggested order for what remains.
