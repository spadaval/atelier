# Project workflows and the authoring trial

Sumeet chose programmable TypeScript workflows. A journal editor can
request another opinion on the same revision. A construction specialist
can reply without advancing the request. The project defines these actions
and decides who can take them. The fixed engineering trial helped identify
which rules belong in the public engineering library.

## What a workflow describes

A project maps each work item type to its own workflow. Its schema,
statuses and transitions are ordinary JavaScript values that can include
functions. Authors can write them directly, import a workflow or use a
constructor. The runtime receives the same representation in each case.

A transition can inspect other items and write its own. Multiple actions
can run in order in one request. Each checks the state left by earlier
actions. If a child stays blocked, its siblings can finish and the parent
can say which child still needs work. Cyclic prerequisites are a reason to
examine the rules. Reopening a closed request is an ordinary status change.

## Separate operations from the state machine

In atelier-yzrp, Sumeet wants to try a project with two independent
collections. The workflow defines valid data and state changes. An
operation declares the states it accepts and calls the public item API.
A client can add a referee report while the manuscript stays in review.
The same accept operation can act from either review or editing.

The previous trial traced predicates back to original TypeScript and
followed helper definitions. That cost most of a 1,882-line inspection
module. For this iteration show the runtime function body and capture
bound arguments separately. The two report thresholds have identical
function bodies. Keep the actual evidence alongside the check.

## What Sumeet is evaluating at atelier-75lp

Can a reader understand a whole workflow in one file, including its data,
authority, rules and effects? Use that as a guide. Share code where it
actually saves work. Count the code behind imports as well as the entry
point. The [five projects](../../../ts/trials/ewfq/README.md) run in memory.
Production delivery still requires Sumeet's explicit decision at atelier-75lp.

## Earlier comparison

Try the whole workflow in project TypeScript. Give the fixed engineering
alternative the same facts and reusable tools. Earlier configurable stages
changed together across five projects (atelier-lbf7 decisions). The 23
record-only merges among 58 first-parent merges on `cf749726e^..5f56d045d` include worthwhile
plan changes. Repeated blocker edits could disappear under either design.
Charge both for glue, duplicated policy, special cases in core and steps
the team still has to remember. Prefer the smaller implementation if both
serve the examples equally well.

## What stays legible without a working module?

Keep the structured facts and explanations with the work. Ordinary trusted
use can run TypeScript just as installed hooks do. Reading an old revision
must still identify the item, the judgment and its subject. Test the files
before deciding that readers need another field or a computed offline view.

## Where does a specialist decision belong?

Start with a question on the work and a link into the owning application.
A projection can bring questions together without a mirrored ticket.
Favor the linked ship unless a shared item eliminates duplicated coordination
without importing asset freshness into Atelier. A stale workflow in Drydock
could explain the stuck tasks even if engineering stages are sufficient.

## What may change before adoption?

Run the new system in an isolated project with its own base and explicit
tool paths. A real assignment there can fail on its merits. This avoids
the mixed-writer hazard without upgrading any host. Keep the installed
CLI for this mission's records. No compatibility promise for obsolete APIs.
Preserve the history and test recovery instead.

## Alternatives raised by contributors

**Upgrade the writers first.** Opus flagged that `ts/packages/core/src/edit.ts`
uses a checklist heading Rust 0.10 refuses (`docs/upgrade.md`). Upgrading
every writer to 0.12 would let them read both headings. It would still
leave the new YAML format unresolved. An isolated trial with its own base
avoids both problems and exercises accepted policy from the outset.

**Ask Kiln directly.** Neon pointed out that Drydock adds checks to the
ordinary code workflow, while assets have distinct stages. Kiln's own
readiness logic has incomplete input tracking (TSK-79). Edit the maker kit
as well as the ship and compare the two answers. ADE already stores flags,
anchors and decisions locally. Direct access to that store might improve
live updates but would leave a fresh clone dependent on it. Try a handoff
that preserves the subject, version, location and rationale in Git first.
