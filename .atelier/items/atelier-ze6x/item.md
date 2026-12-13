---
schema: atelier.item
schema_version: 3
id: atelier-ze6x
title: Run an ordered batch of individual transitions and keep successful work when one is refused
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ad998a2b0-4d04-49ca-9c29-6dc72cd69537%3Adelegate-task%3A9fc16f59-af7b-4ce0-873b-c8b6cc306554
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T20:02:57.932160759Z
---

## Goal

A person can close several related issues together even when one is blocked.
Show how an ordered list of individual actions works in the five-project
trial. Keep each success, explain each refusal and let the person finish the
remaining work later. Leave workflow definitions unaware of batching.

## Done when

- [ ] Demonstrate one call with a list of single-item requests and one actor. Reuse the existing execution path in order, including input, authority and live prerequisites. Return each actual outcome and continue after a refusal. No rollback, automatic retries or special multi-item transition.
- [ ] Show a bug and its related issue finishing together, and children followed by their epic in the same batch. Include a blocked child between two successful siblings. Keep both successes, name the blocked child on the refused parent, then finish only the outstanding work. Verify unrelated records and original successful records stay unchanged.
- [ ] Fix the lead's reproduction on 68bade141. An approved engineering item with passing checks and blockedBy pointing to a missing ID completes today. A missing explicit dependency must hold up both start and completion in discovery and execution, naming that ID. Exercise resolving the dependency. Keep dependency queries and cycle reporting consistent.
- [ ] Include the actual outcomes in the trial command and a short runnable example in its README. Verify all five projects, typechecks and focused tests. Keep plain TypeScript composition and one target per transition.

## Scope

Only the in-memory ts/trials/ewfq trial and item record. No new production
commands, Git publishing abstraction, or transaction support. Preserve
atelier-75lp for Sumeet's decision. Submit the implementation and return
the review task to the lead for independent review. Do not delegate or merge.
