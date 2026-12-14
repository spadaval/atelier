---
schema: atelier.mission
schema_version: 3
id: atelier-ghx8
title: Let projects define how agent teams work in atelier.ts
status: done
labels: []
lead: mcp:launch:074ab8f919541de3f29861f33c9afdde9e740ba2c7fd6e3defdd9ea7a74fff25
planners:
- 9c3cc1f0-f1ae-4b0e-ac54-b4fea7a9ffe8
- mcp:launch:074ab8f919541de3f29861f33c9afdde9e740ba2c7fd6e3defdd9ea7a74fff25
created_at: 2026-12-13T07:02:22.890151968Z
---

## Why

On 13 December 2026 Sumeet asked for a programmable Atelier and examples
he can use to judge it. A team needs one place to pick up a piece of work
and understand who can do what next. Today a project can change a review
brief, yet Atelier decides what a branch owns and what its arrival means.
Those decisions belong with the work.

## Outcome

A project author defines a typed workflow per item type in `atelier.ts`.
An agent can inspect work, run a short TypeScript expression or script
with `atelier eval`, and reuse ordinary project exports. Direct callers and
the CLI use the same public API. Every successful change stands on its
own, including when the next step fails.

## Success criteria

- Preserve the reviewed trial comparisons and Sumeet's decision in
  [decisions.md](decisions.md). Show what was kept and what was deferred.
- An external TypeScript consumer can define, read, create, update and
  transition Git-backed items without installing operations. Demonstrate
  state typing, descriptions, guards and useful refusals. Removing an
  occupied state leaves records readable. Writes fail until manual repair.
- Use the built CLI outside this tree. Run inline code and a script file,
  call an exported helper and a local import, inspect results from a new
  process, and recover after partial failure. Verify project trust and
  accepted policy selection with divergent branch and worktree helpers.
- Provide one documented way to run editable Atelier, Kiln and four industry
  examples from a clean checkout. Show state discovery, evidence, direct
  edits, and a changed rule through the delivered API and CLI.
- Verify the TypeScript build, targeted tests, existing repository checks
  and an unconverted v3 checkout. Ordinary commands retain their existing
  behavior. Record the limits of the opt-in system.

## Scope

The trials and decision at atelier-75lp are complete. Deliver the public
workflow model and record API in atelier-dz9w, the CLI and project loader
in atelier-8kyf and the consumer examples and end-to-end checks in
atelier-zhpk. See [architecture.md](architecture.md) for the contract.

On 14 December Sumeet limited delivery to the underlying system and eval.
Defer the operations model. Keep engineering adoption (atelier-n248), Desk
and other clients (atelier-5l1y), and a fresh engineering mission and
retirement of old paths (atelier-xgqg) as separate backlog work.
This mission does not replace the existing engineering lifecycle.

## Authority

The lead owns reversible implementation choices, including replacing parts
of the TypeScript rewrite. Keep independent agent review distinct from
human authorization. Only Sumeet can choose the architecture at atelier-75lp,
change product direction, authorize spending, credential or security policy
changes, or accept irreversible loss. No simulated human decision can
satisfy that checkpoint.

Use reviewed Atelier branches and pull requests. Keep this mission's own
records readable by the installed tool. Keep experimental records
and writes to other projects in disposable repositories. The ordinary
install from master must still work on current v3 repositories without
conversion. Keep any incompatible runtime opt-in until separate adoption.
Leave the linked Agent Factory skill and AGENTS.md workflow instructions
to atelier-zmho. No release, host upgrade, live migration, Kiln adoption,
replacement ADE, or agent launcher.
The trials cannot establish production adoption costs or improved model
judgment. Kiln adoption remains a separate decision in atelier-z7m8.

## Plan responses

- 1-mdlx.1: fixed in 2ec9f501de476c57b1cca481841c0d154c447e2d
- 1-mdlx.2: fixed in 2ec9f501de476c57b1cca481841c0d154c447e2d

## Result

Projects can now define one workflow per item type, inspect its states
and rules, and use ordinary TypeScript functions from `atelier eval`.
The [public API](../../../ts/packages/workflows/README.md) and the CLI
share validation and storage. The [decision](decisions.md) explains why
we kept the typed state machine and deferred operations. The
[trial comparisons](../../../ts/trials/README.md) remain available.

### Verification on master at `b3038592b`

- A TypeScript consumer outside the checkout created, read, updated and
  transitioned a record. It inspected named fields, hit a guard, corrected
  the data and reopened the result. Removing an occupied state preserved
  the data and prose for diagnosis. Writes resumed after manual repair.
- A clean clone and a compiled Linux CLI each passed all 63 checks in the
  [walkthrough](../../../ts/examples/README.md). These cover Atelier, Kiln,
  Journal, Construction, Localization and Film. All four documented edits
  reached the changed behavior. With two reports required, Journal showed
  one report on file and refused the revision request. Filing the second
  report let the editor retry successfully.
- The standalone executable passed 46 assertions outside the source
  tree. Untrusted project code left the marker untouched. After trust,
  imports used the accepted base despite branch and working tree edits.
  Inline code and script files could call helpers. A fresh process saw
  the first write after a later step failed. A fresh clone recovered
  an earlier Kiln judgment from Git.
- Typechecking and 149 focused tests passed locally. The
  [CI job](https://github.com/spadaval/atelier/actions/runs/49405941381/job/152068333017)
  built both executables and reported 770 passing tests, five skips and
  zero failures. All 11 checks passed. Ordinary commands on an unconverted
  v3 checkout could inspect, check and claim work without creating new
  workflow records.
- The independent closing assessment found no blockers. An external
  consumer passed four negative type checks. A fresh clone recovered
  typed dates, numbers, prose and history. Separate worktrees used the
  same accepted policy and kept their edits local. The assessor also
  ran 22 regression tests and reproduced the Film and Journal results.

### Limits

Trusted TypeScript runs with the caller's privileges. Predicates are
synchronous and actor strings are local claims. Each successful
write persists independently in `.atelier/work/`. Git publication is
explicit. Separate branches can claim the same item. The rules validate
snapshots and transitions. Helpers append film takes by convention.
A direct edit can replace earlier takes if the selection still matches.
The examples use disposable repositories. No host, client or live project
was converted. Engineering adoption, Desk integration and a fresh mission
remain separate work in atelier-n248, atelier-5l1y and atelier-xgqg.
