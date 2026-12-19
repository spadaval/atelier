---
schema: atelier.item
schema_version: 3
id: atelier-0c1a
title: Start a plain decision note and check its citations without registering a folder
status: building
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3A88b047c2-1bfa-49ed-90c3-2c73ba37987d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-19T21:16:35.999Z
---

## Goal

Someone returning to a decision needs its evidence and the next useful
action. Today Library can follow a link but a writer starting in a new
folder has no small example or check for leaving those clues. Give a
project a plain Markdown starting point that works in an existing layout
and stays optional.

## Ready for review

- [ ] Show the suggested layout and provide copyable starter text for a
      project overview and one decision. Include the decision, evidence,
      rejected option and reason, and next check. Offer a command to
      print the starter without writing to the project. Show safe use
      in a new folder and a project-specific template or heading override.
- [ ] Offer a separate, opt-in check for a chosen decision file. Flag
      missing evidence, an empty next check and malformed Atelier
      addresses with useful locations. Count real Markdown citations
      including references. Exclude examples in code and front matter.
      Reuse the Library parser. Never read through a link, infer a grant
      or treat a note as a typed work record.
- [ ] Exercise a fictional return. Start in a new folder, cite a relative
      file and a project, find and fix a bad citation, and repeat with a
      project override. Show that unrelated files, the index and branch
      stay intact. Show both the passing and failing commands. Run tests,
      typecheck and repository checks.

## Scope

Keep this a small runnable example in the TypeScript component with
discoverable instructions. No new installed commands, required folders,
registry, automatic hooks, network calls, reader gates or record changes.
Existing projects may ignore the example completely.
