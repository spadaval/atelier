# Backlog

*Part of the `latest` workflow. It replaces the default backlog pass. Both
the product manager and the gardener keep the backlog worth working from.*

Read the open items and missions (`atelier-next list`, `atelier-next show
<id>`) and check first what most often moves: items waiting on a condition
that may now hold, and items naming code, commands or decisions that may
have changed.

## Drop only on proof

Drop an item with `atelier-next drop <id> --reason "<proof>"` once you can
show, against its Goal and each unticked line, that nothing is left to do:
the need is gone (name the commit that removed it), the behaviour is
already there (name the test or commit), or another item holds all that
remains (name it). A search that finds nothing an item names shows only
that its wording is old: trace what replaced that code. If the work is
still wanted, rewrite it against today's code with `atelier-next set` or an
edit on a backlog branch.

## Never without the human

Leave these to the human, as one short numbered list of calls, each with
evidence they can check in a minute and your recommendation:

- an item they asked for or set aside themselves;
- real work you could do but may not want;
- a change of priority, or of order between missions;
- forming a mission, or dropping one that is not wholly stale.

A started item, and an item in a mission another thread leads, belong to
their owners: tell them what you found.
