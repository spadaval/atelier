# Backlog

*Part of the `latest` workflow. It replaces the default backlog pass. Both
the product manager and the gardener keep the backlog worth working from.*

Read the open items and missions (`atelier list`, `atelier show
<id>`) and check first what most often moves: items waiting on a condition
that may now hold, and items naming code, commands or decisions that may
have changed.

## Drop only on proof

Drop an item with `atelier drop <id> --reason "<proof>"` once you can
show, against its Goal and each unticked line, that nothing is left to do:
the need is gone (name the commit that removed it), the behaviour is
already there (name the test or commit), or another item holds all that
remains (name it). A search that finds nothing an item names shows only
that its wording is old: trace what replaced that code. If the work is
still wanted, rewrite it against today's code with `atelier set` or an
edit on a backlog branch.

## Decide, then tell the human

Reorder, reprioritize, rewrite, file and drop on your own judgment, and give
the reason in the record. Each of these is a commit the human can revert. End
the pass by telling them what you changed, with the calls they are most
likely to disagree with first. An item they asked for or set aside themselves
stays unless the proof above holds: talk to them about it. Forming a mission is
a conversation with them too.

## When an item waits for the human

Label an item `needs-human` only when its next step is one a revert cannot
undo (lost data, money spent, credentials, anything sent outside), or one
only a person can do, such as testing on their phone, or when the human has
set it aside until they say otherwise. Say in its Goal which it is, and what
you recommend. Anything else labelled so is a decision nobody took: take it,
write it in the item, and remove the label with `atelier set`.

A started item, and an item in a mission another thread leads, belong to
their owners: tell them what you found.
