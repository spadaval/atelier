# Delivery contract for the workflow core and eval

Keep one supported runtime under `ts/packages`. The existing v3 tool
and its trust, extension and installation paths must continue working.
Use a distinct opt-in record layout in the checkout. Write human-readable
YAML suitable for Git, preserve prose, and leave Git publication explicit.
The record location, identifier and schema belong in the public docs.
Use disposable repositories for every example and migration experiment.

A project exports workflows keyed by item type and ordinary named
TypeScript helpers. The core owns item loading, schema validation, valid
states and transitions, and persistence. It can expose related items to
conditions. A single update or transition changes only the chosen item.
The public API must work without the CLI, an operation registry or a
project-specific exception. Read malformed or obsolete work for diagnosis
without running a transition. Reopen it after the user fixes the file.

For deterministic predicates in a fixed context, a successful creation or
mutation must reopen as the same readable typed target. Persist only data
that survives the codec, YAML and public snapshot round trip, and refuse
unsupported decoded containers or class instances with a useful
diagnostic. Validate the proposed snapshot using the same bounded rules
as a fresh read before publishing. Each call remains one item write,
never a transaction over multiple items or calls.

The CLI owns argument parsing, project loading, evaluation and output.
Use the existing clone trust boundary. Load the project and its relative
helpers together from the accepted base. Read and write work in the
current checkout. Distinguish explicit caller code from accepted policy.
Run trusted TypeScript with normal process privileges. Make that visible
in help. Ordinary commands must not execute eval code or adopt a new
record format merely by opening a repository.

Support `atelier eval '<code>'`, `atelier eval <id> '<code>'` and
`atelier eval --file script.ts` with optional item context. Let a caller
inspect items, use the current actor and call project exports. Document
bindings and name collisions. The command can sequence edits to multiple
items using public methods. Each method commits its own change to disk.
Report errors and the completed work truthfully. Do not roll back earlier
writes, retry a script, or claim that external effects can be undone.

New delivery checks live in the three item records. The rest of this
document records the original comparison and later adoption concerns.

## Original trial design

Atelier baseline `5f56d045d`. Kiln baseline `73a7615` in the separate Kiln
repository. Use small reproducible fixtures with provenance. Keep private
project contents, captures and live user data out of the public repository.

## Where policy lives today

- Under `ts/packages/core/src`, inspect `lifecycle.ts`, `actions.ts`,
  `orientation.ts` and `endings.ts` together. A change to who may act
  has to reach both the operation and the advice. `commit.ts` can touch
  other checkouts. Exercise a dirty one before carrying that behavior over.
- `ts/packages/workflow/src/engine.ts` loads one trusted module from the
  accepted base for brief and validation. It cannot resolve a project's
  local helper from that snapshot. `policy.ts` pins the source. Test local
  imports through the standalone build before relying on them.
- `ts/packages/desk/src/act.ts` publishes via a separate checkout.
  Kiln's `packages/workflow/src/process.ts` inspects live inputs.
  See `experiences/drydock/src/workflows.ts` for the distinct rules and
  known gaps in ship freshness, and `packages/ade/src/ade-url.ts` for
  navigation. The Lance question lives in the ships-pipeline mission.

## A fair comparison

Share one set of YAML fixtures, operations and test drivers. The smaller
design keeps engineering stages fixed and lets projects add typed fields,
guards, derived relationships, guidance, judgments and views. External
domain tools may own their process. Count that code too. In the other
design, ordinary project TypeScript also defines types, stages, relations,
authority and completion. Build only enough of each to reveal differences.
If a case cannot be expressed, exhibit the exact missing action or the
duplicate state it forces. Never count a stubbed success as a working case.

**First slice.** An external project runs a bundled workflow, adds a rule
from a local module and uses the built CLI to submit a change, discover
what a reviewer can do, record a reasoned verdict and see the result
from a second checkout. Show the item diff, review and actual rule source.
Compare the code a project author writes and every private exception.

**Read and execute.** Treat installing project code like installing hooks.
Trust a project once and run its workflow normally. Exercise the compiled
CLI outside the source tree without an ambient dependency install. Change
an imported helper on a branch. Preview it explicitly, then demonstrate
that the accepted policy still judges the change. With trust withheld or
an obsolete module unavailable, inspect the historical record and identify
which live judgments cannot be made. No parallel evaluator.

**Rewrite replay.** Reproduce the gz5j split, the svrd ruling that created
lg09 and the changing prerequisites of k2if from atelier-lbf7. Use the same
protected-base constraints for both trials. Compare explicit links with
derived blockers and batching. Count record writes, merges, conflicts and
human interruptions for the replayed subset. Check every genuine blocker
by name and reason. Separate useful decisions from administrative edits.

**Delivery.** Exercise two claims from disconnected clones, make the
winner and recovery rule explicit, refuse stale approval after an edit,
then fix and re-review. Exercise one change contributing to several items.
Distinguish delivery, each result and an asset's later fitness. Recover
reasoning from a fresh clone after a squash without relying on private refs.

**Attention.** Present a plan and the Lance question in one trial inbox.
Show who can act, what waits, why and which version they are judging.
Open ADE by link. Move a draft pin without committing. Race an agent edit
with a CLI or UI response. Identify each write target and recheck the
revision there. Preserve unsaved work. Distinguish direct and relayed
answers and the limits of local identity (atelier-kmb9). Count interruptions.
Use real clients on copies and identify any fixture-only interactions.

## Which revision does a decision cover?

In both trials, a branch that records a decision can still hold an old
copy of the asset. The first reviews of atelier-19s9 and atelier-ygil
found that reading that copy made a later accepted change invisible.

- Read the proposed change from the candidate revision under review.
  Keep the subject revision and rationale with the decision.
- For a linked asset in Git, evaluate current fitness against the latest
  fetched accepted base. Read the decision from its own branch. Name
  the source of each read. A local fetch says nothing about subsequent
  changes on the remote.
- Check again at execution. Keep historical inspection pinned to the
  requested revision. If the owning tool cannot account for a relevant
  input, report freshness as unknown.
- In a second checkout, advance the accepted asset while the decision
  branch stays open. Show what the actor sees, try the action and
  demonstrate how a new judgment becomes visible to the next actor.

## After the architecture decision

Keep TypeScript, Effect and Bun. Start with core handling record access,
identity, queries and operation discovery and invocation. Expose reusable
Git, delivery, review, guidance and history functions. Put engineering
choices in the engineering preset to the extent the selected design allows.
Clients ask for possible actions, recommendations and reasons to wait.
Execution rechecks the target even after a successful preview.

Use stable identities and typed YAML with Markdown prose. Keep long reviews
and designs beside the item. Record what was checked, why it convinced
the reviewer, deliberate omissions and uncertainty. Reference bulky
evidence. Use Git for sharing and ordinary TypeScript for composition.
No parallel synchronization service, SQLite cache, schemes or UI language.

Reconcile history against `ts/scripts/history.ts` and `4c777431c` where
140 of 170 finished items stored `approved`. Compare IDs, endings,
assignments and outstanding decisions. Test record conversion and reversal
on copies with open work. Run `bun run typecheck` and relevant `bun test`
suites in `ts/`, build with `bun run build` on a build host, and run the
affected Desk, extension and Pi suites. Verify clean setup, stale-head
refusal, failing checks, self-review refusal and integrated delivery on
the assembled result. Document which parts remain experimental.
