---
schema: atelier.item
schema_version: 3
id: atelier-ls8i
title: Refuse a plain start of an item another thread has just started, instead of taking it over
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T23:11:58.882Z
---

## Goal

Two threads that run `atelier start <id>` on one open item get different
answers depending on a few milliseconds. If the second reads the item before
the first has made its branch, it is refused: "was made by another thread
first". If it reads the item just after, it takes the item over, exits 0 and
prints "Took over <id> from <thread>". The thread that lost the item is not
told. It keeps building, and learns of it when `submit` refuses it as not the
holder.

The test for atelier-f8yz showed this: its two threads started one item at
once, and in CI both were sometimes answered with success. The same happens
to two threads that each read "can start now" in `atelier status` and start
the item a second apart.

A take-over is wanted when the holder is gone, so it must stay possible for
any thread. What is missing is that the caller says it means one. Decide how:
for example, a plain `start` of an item someone else holds refuses, names the
holder and prints the command that takes it over.

## Ready for review

- [ ] A test starts an open item as one thread, then runs the same plain `start` as another. The second is refused, the refusal names the holder and the command for a take-over, and the item's branch does not move.
- [ ] A test takes the item over with that command, and the record names the new holder.
- [ ] `atelier status` and the guidance print the take-over command wherever they offer a take-over, and `docs/product.md` and `docs/design.md` say the same.

## Scope

In: how `start` tells a first claim from a take-over, and the text that offers a take-over.

Out: who may take an item over, and the race that atelier-f8yz tests.
