---
schema: atelier.item
schema_version: 3
id: atelier-gfrj
title: Exit non-zero from atelier review when its brief's handler was refused
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T11:53:59.669Z
---

## Goal

`atelier review <id>` opens the review and then prints the brief. Where the
project's `review` handler is refused (it throws, hangs or returns the wrong
shape), the command prints the refusal in place of the brief and still exits
0, because it takes only the brief's text and reports the review it opened.
A reviewing agent that reads the exit status carries on without the
project's own brief. A reader of atelier-sabl found it; the behaviour is
older than mission atelier-a7yt.

## Ready for review

- [ ] `atelier review` exits non-zero when its brief was refused, says that the review was opened and how to print the brief again, and a test shows it.

## Scope

In: the `review` command's use of the brief in `ts/packages/cli/src/main.ts`.
Out: what `brief` itself refuses.
