---
schema: atelier.mission
schema_version: 3
id: atelier-ghx8
title: Let projects define how agent teams work in atelier.ts
status: open
labels: []
lead: mcp:launch:074ab8f919541de3f29861f33c9afdde9e740ba2c7fd6e3defdd9ea7a74fff25
planners:
- 9c3cc1f0-f1ae-4b0e-ac54-b4fea7a9ffe8
created_at: 2026-12-13T07:02:22.890151968Z
---

## Why

On 13 December 2026 Sumeet asked for a programmable Atelier and examples
he can use to judge it. A team needs one place to pick up a piece of work
and understand who can do what next. Today a project can change a review
brief, yet Atelier decides what a branch owns and what its arrival means.
Those decisions belong with the work.

## Outcome

An ordinary project gets a working engineering process without configuration.
A team can open `atelier.ts`, change how work moves between people and
agents, and see the same change through its tools. Atelier’s bundled
engineering workflow uses the public API on a copy of Atelier. The team can
keep a bug, its fix and the reason the reviewer accepted it together in Git.

## Success criteria

- Sumeet can run and edit the examples in [the walkthrough](design.md).
  Give one command to run them from a clean checkout and a short trace of
  who acts next and why. Show the implementation underneath the presets.
- Run the [paired trials](architecture.md) against the same inputs. Before
  production work, show Sumeet what each design can express, where it needs
  special treatment and what it costs. Record his choice in decisions.md.
- Land a bug fix and its record in the same changeset. From a fresh clone
  after a squash, recover the bug, the fix, the revision examined and the
  reviewer's reason for accepting it. Reproduce the failure before the fix
  and show the same check passing afterward.
- Run the chosen system on a fresh, useful engineering mission with separate
  agents in an isolated repository. From a clean clone, an independent
  agent reconstructs intent, assignments, contested decisions, review
  evidence, omissions, delivery and remaining work. Check that account
  against the actual changes and judgments. A missing or incorrect material
  fact in any category fails the reconstruction. Separately check the
  integrated result against the mission's acceptance test.
- Exercise the built CLI and Desk together. Agreement on next actions,
  refusals, applied answers and stale decisions must survive a changed
  revision. Run the TypeScript checks, affected client suites, repository
  CI and historical comparisons in architecture.md. Report intentional
  differences, code retired, remaining exceptions and untested paths.

## Scope

**Enablers and trials.** Start with one complete review in atelier-u3i8.
Then run the rewrite replay in atelier-19s9 and the cross-industry and
Kiln examples in atelier-ygil. Both feed atelier-75lp, the human decision.
The lead brings a recommendation and working examples. If neither design
earns the investment, record the result and stop for redirection.

**Delivery after that decision.** Build the chosen runtime in atelier-dz9w,
use it for engineering in atelier-n248, connect clients in atelier-5l1y,
then prove it on real work and simplify in atelier-xgqg. The lead may
reshape those assignments as the examples teach us more.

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
