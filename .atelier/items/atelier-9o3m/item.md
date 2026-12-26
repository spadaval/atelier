---
schema: atelier.item
schema_version: 3
id: atelier-9o3m
title: Refuse a card body that is not UTF-8 in atelier card add, in place of sending other characters
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T13:33:46.052Z
---

## Goal

`atelier card add` reads the body from `--body-file` or standard input and
turns bytes that are not UTF-8 into U+FFFD before it sends them. So a Latin-1
file holding `naïve` makes a card that says `na�ve`, the command exits 0,
and nobody is told. Found while doing atelier-y0mw, whose server check cannot
see it: the text is well-formed by the time it arrives. The server and
`card import` refuse such bytes already.

## Ready for review

- [ ] `card add` with a `--body-file`, or a body on standard input, that is
  not UTF-8 is refused in one line that names the source, before any request.
- [ ] `card.test.ts` covers both, and fails without the change.
- [ ] A body in UTF-8 is sent as it was before.

## Scope

`bodyOf` in `ts/packages/cli/src/card.ts`, the default `stdin` it is given,
and `ts/packages/cli/test/card.test.ts`. No change to the server.
