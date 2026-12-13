---
schema: atelier.item
schema_version: 3
id: atelier-8gf9
title: Make the workflow trial prove refusals and report when project code ran
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa9791ff6-f066-4de4-9b0f-6f8d44f4e86c%3Adelegate-task%3A2a07faa5-731e-492c-9bde-928a29cfd205
ready: null
trivial: null
caused_by: atelier-u3i8
created_at: 2026-12-13T07:57:31.174472462Z
---

## Goal

Make the evidence for atelier-75lp reliable. On 01a941d48 the first
trial still passed when ten expected refusals returned unrelated Git
errors. In both designs a preview that removed atelier.ts claimed to be
authoritative, and a module that threw during import appeared never to
have run.

## Done when

- [ ] In both designs each expected refusal in the review trial checks the failed operation and the specific rule or policy reason. An unexpected success, unrelated failure or missing reason fails the scenario and the command. Test those failures and show the actual result in the trace.
- [ ] Preview a deletion of atelier.ts with --preview, --preview-ref and --preview-worktree. Each shows the bundled default as a preview. Ordinary discovery still shows the accepted latest rules as authoritative.
- [ ] A historical module that runs and throws leaves the record readable and reports the failed evaluation honestly. Distinguish an attempted import from a skipped one. Prove --no-code and untrusted inspection run no project code.
- [ ] Run the paired trial and its regression tests. Give the command that works from a clean checkout, including installation of the locked TypeScript dependency.

## Scope

Cover the three findings from the independent post-merge review of
atelier-u3i8. Keep changes under ts/trials and use disposable repositories.
Check the trial CLI's related read paths for the same mistakes. The
delivery rules and stale approval checks belong to atelier-19s9.
