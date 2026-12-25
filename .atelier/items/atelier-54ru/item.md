---
schema: atelier.item
schema_version: 3
id: atelier-54ru
title: Tell a thread that runs atelier authorize why it is gone, instead of printing 100 lines of help
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:5ce14e978491c7cc7aec2cc05310c22d51f4cfa11a16cadb591705ce9f302384
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T00:46:10.576Z
---

## Goal

A thread following old instructions that runs `atelier authorize` learns that a plan needs nobody's sign-off and how it merges. atelier-6bt0 wrote that refusal, but took `authorize` off the list of commands, so the check for unknown commands came first and printed 100 lines of help. That check should also name the command it does not know.

## Ready for review

- [x] `atelier authorize <MISSION>`, with or without `--direction`, prints the explanation and not the help.
- [x] Any other unknown command is named in one line that points to `atelier --help`.

## Scope

In: the CLI's command dispatch and its test.

Out: how other wrong arguments print the help.

## Report

`atelier authorize` now prints its one-line explanation: the check moved ahead of the unknown-command check. An unknown command prints "`aprove` is not an atelier command: `atelier --help` lists them" instead of the full help. `ts/packages/cli/test/forms.test.ts` covers both, and fails without the change.

atelier-6bt0's Report said the old command "is refused with an explanation". It was refused without one, because no test ran it.
