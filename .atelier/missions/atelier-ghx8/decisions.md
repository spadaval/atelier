# Project workflows and the authoring trial

Sumeet chose programmable TypeScript workflows. A journal editor can
request another opinion on the same revision. A construction specialist
can reply without advancing the request. The project defines these actions
and decides who can take them. The fixed engineering trial helped identify
which rules belong in the public engineering library.

## Decision at atelier-75lp on 14 December 2026

Sumeet directed us to implement the underlying workflow system and an
`eval` command, and to revisit operations later. This authorizes delivery
of those two pieces. Production adoption is separate.

The fixed lifecycle forced unrelated projects into engineering stages.
The programmable trial let a journal editor accept from two states and
a referee report without changing state. The last trial at `58b1fd0e9`
also demonstrated that the state machine can run without its operations.
Supporting a second description of each permitted edit added ceremony.
The five projects plus shared engineering grew by 305 lines across that
iteration. A script can do one-off work, compose calls and graduate into
an exported helper without another execution model.

Keep ordinary typed objects, functions, reusable constructors and explicit
state references. Aim to read a workflow in one sitting. Descriptions
orient the reader. Show predicates as runtime functions with arguments
when available. Original TypeScript source reconstruction is unnecessary.

Validate the schema, the state an item will occupy and the requirements
of its transition. A review before completion is a project rule. The
exact steps used to prepare that review are a program. Omit the generic
mutation policy table and any requirement to prove how an edit was made.

Each mutation stands on its own. A refused call stops an uncaught script.
Already successful calls persist. Another branch can independently claim
the same issue. Use the state and files in the current checkout to reject
an already held claim. Avoid a global lock or a revision protocol.
Undefined or invalid states require manual correction before work resumes.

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
