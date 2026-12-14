# Evidence for the architecture decision

## Resolution of the first plan review

I agree with the two objections in [1-mdlx](reviews/1-mdlx.md) despite
the approval in [1-7tb3](reviews/1-7tb3.md). The original criteria could
pass without recovering a bug and its review rationale or checking an
existing installation. Commit `2ec9f501d` added both requirements.
The [engineering replay](../../../ts/trials/19s9/comparison.md) covers the
bug trail. The delivered CLI keeps the new workflow opt-in and the six
examples include a compatibility check on an unconverted v3 repository.
Guidance for installed hosts stays with atelier-zmho. The assessment of
a fresh engineering mission remains separate work under atelier-xgqg.

## Delivery scope chosen on 14 December 2026

Sumeet approved the public core and eval. See [the decision](decisions.md).
Narrowing the mission keeps the first deliverable usable without committing
to operations or replacing the installed workflow. Retain the trial history
and the existing engineering, client and adoption checks in their follow-up
items. A separate decision to start engineering adoption can release them.
The unrelated T3 extension mission is unchanged.

## Earlier in-memory examples for atelier-75lp

Start with the [five editable projects](../../../ts/trials/ewfq/README.md).
Run them from the repository root.

```sh
(cd ts && bun install --frozen-lockfile) && bun ts/trials/ewfq/run.ts
```

Sumeet settled programmability. The design question is how a project
expresses its policies and which guarantees the runtime supplies. Each workflow is an ordinary object. Each transition can read other items and
change only its target. Ordered batches retain partial successes.

At ec5907e62, the seven in-memory scenarios preserved the original 100 transition outcomes
and added a refusal for a false discipline claim. Both typechecks and 34 tests
passed on master. The earlier experiments below cover Git and client behavior
separately. The decision above supersedes the earlier proposal.

## Earlier comparison at atelier-75lp

**Original recommendation.** Let projects define
actions and stages in TypeScript. Ship engineering as a public preset
that works without a project file. Keep Git writes, revision selection,
history and execution checks in the runtime. For Kiln, link to the ship
and keep asset checks and editing in Kiln. Adoption is a separate decision.

The strongest reason is the handoff after a review. In the
[journal example](../../../ts/trials/ygil/examples/journal/atelier.ts),
the editor can accept revision 2 or ask for another report on that same
revision. A referee cannot accept it. Both paths keep the decision letters.
The fixed engine can restrict who reviews, but has no action for consulting
another referee. A team would need to encode that step in a separate tool
or track it by hand. The same limitation shows up in the lead ruling
when engineering review reaches its round limit.

### Try it from a clean checkout

From the repository root with Git and Bun, run all six projects and the
inbox on disposable copies. The command installs locked dependencies
inside the checkout and builds a temporary trial CLI.

```sh
(cd ts && bun install --frozen-lockfile && bun trials/ygil/run.ts)
```

Compare each entry file with its adjacent helpers. The runner checks
expected outcomes, so a rule edit can deliberately turn a passing case
into a refusal. For instance, change `minReports` from 1 to 2 in the
journal entry and rerun. The editor now needs a second report
to accept revision 2 after consultation. Direct acceptance from the
editor’s desk still works. The second path fails its original expectation,
so the runner exits 1. The [strict example](../../../ts/trials/ygil/examples/journal/atelier-strict.ts)
already exercises the two-report policy on revision 1.

After an edit, use the actual `ok` and `reasons` fields. The formatted
step summary can retain the original expected outcome (atelier-1g3h).
This command shows the editor's two attempts after the edit with jq.

```sh
bun ts/trials/ygil/run.ts --json | jq '.projects[2].programmableSteps[] | select(.command == "act ms-101 accept" and (.actor | startswith("editor:"))) | {checkout, ok, reasons}'
```

| Project | Next action and its reason |
| --- | --- |
| [Atelier](../../../ts/trials/ygil/examples/atelier-self/atelier.ts) | The lead can start cutover after the required child lands. Unrelated follow-up stays open. |
| [Drydock](../../../ts/trials/ygil/examples/drydock/atelier-linked.ts) | The design owner must revisit the cooling answer after the accepted ship changes. An untracked maker-kit change leaves fitness unknown. The [strict trial](../../../ts/trials/ygil/examples/drydock/atelier-ship-strict.ts) requires evidence before certification. |
| [Journal](../../../ts/trials/ygil/examples/journal/atelier.ts) | The editor decides whether to consult another referee after the author responds. |
| [Construction](../../../ts/trials/ygil/examples/construction/atelier.ts) | Two specialists reply. A manager selects the official response and can reopen the question for a revised drawing. |
| [Localization](../../../ts/trials/ygil/examples/localization/atelier.ts) | Only the French reviewer needs to act after a French edit. Both reviewers need to act after the shared source changes. |
| [Film](../../../ts/trials/ygil/examples/film/atelier.ts) | A supervisor can select take 3 while take 4 exists. Reusing a take number is refused. |

### What the extra machinery buys

At `e576c4db6`, the [programmable engine](../../../ts/trials/engines/programmable.ts)
and [public engineering preset](../../../ts/trials/public/engineering.ts)
total 654 lines. The [fixed engine](../../../ts/trials/engines/fixed.ts)
and [configuration helper](../../../ts/trials/public/fixed.ts) total 490.
Those are file sizes including comments. They exclude the
[workflow API and decision helper](../../../ts/trials/public/workflow.ts),
[CLI](../../../ts/trials/cli/main.ts), Git and YAML support, and project
rules. The [grouped delivery example](../../../ts/trials/19s9/examples/programmable-grouped-delivery.ts)
alone takes 359 lines for the ruling, delivery and reverification rules.
This trial did not build equivalent external tools for the fixed design
or measure production maintenance cost.

Both designs handled the engineering basics. In the four-event replay,
batching reduced total merges from 19 to 12, including nine common
landings. Deriving blockers from child links avoided four edits to parent
records and the one observed conflict in both designs. Either could
land the compiler and a partial runtime result in one squash. The fixed
version needed someone to author the extra records before merging.
The programmable version offered a validated delivery action and could
publish a new fitness judgment without reopening delivered work.

After the install above, run `bun ts/trials/19s9/run.ts` for the
[engineering replay](../../../ts/trials/19s9/comparison.md) and
`bun ts/trials/u3i8/run.ts` for the [review and policy trials](../../../ts/trials/u3i8/comparison.md).
In both designs the same regression failed before the fix and passed
after it. A fresh clone recovered the bug, patch, reviewer and reason
after branch deletion. Applying the saved patch reproduced the reviewed
file contents. The original pre-squash commit object was unavailable.

The [inbox trial](../../../ts/trials/ygil/comparison.md) used the Desk
handler and compiled CLI. Both write targets rejected stale answers.
Drafts and pins survived in a simulated ADE store outside Git. The link
round-tripped through Kiln's URL codec at `73a7615`. The live ADE
viewport, authenticated human identity and real forge enforcement were
outside the trial. Interruption counts are scripted estimates.

## First review, 13 December 2026

The first trial landed at 01a941d48 after a separate Gemini reviewer
gave conditional approval. The implementer fixed all three conditions.
The requested GPT-6.1 Sol review at xhigh took place after merge. Sol
verified those fixes and found three more problems in the evidence.
I checked the probes against the runner, loader and CLI. All three
findings hold. The comparison now depends on atelier-8gf9 so that a
successful run proves the refusals and distinguishes preview, execution
and skipped evaluation. The lead will assign subsequent reviews directly.

The delivery trial in atelier-19s9 resolved atelier-u3i8/1-goo8.4.
Both engines refuse subsequent code edits and accept record-only edits.
The second review found that reverification could also publish pending
code. The lead fixed that condition, including a move into the records
directory. Both the offer and the attempted action now refuse it.

## Redesign before delivery

Sumeet clarified that programmability is settled. He wants to judge the API
and where project policy ends. The first examples made authors learn bespoke
override rules and write storage code. In atelier-ewfq, try one workflow per
item type and one target per transition across Kiln, journal, construction,
localization and film. Other items are readable. Sequence changes and derive
freshness. Keep the original comparison available. This iteration stays
inside the trial at atelier-75lp. Delivery still needs Sumeet's decision.

## Several actions in one request

Sumeet wants to close related issues together without requiring atomicity.
The lead tried an ordered list on the merged five-project trial. Two children
completed despite a blocked sibling, and the parent stayed open. A missing
blocker incorrectly allowed completion. Keep this experiment and fix the
missing dependency in atelier-ze6x. Each operation rechecks the current
item and can succeed or fail independently.

The independent Sol review of the merged examples found ambiguous ship
identities and self-declared structural replies. The lead reproduced both
and found an analogous pair of translations. Fix those project rules and
the unlinked delivery test in atelier-9ej1. Keep the runtime independent
of these domains.

## Authoring the five workflows

Sumeet clarified that the plain object is the representation. A project
can use a constructor or a merge function to produce it. In atelier-mqnp
rework the five examples in place, starting with the construction team's
specialist roster and required replies. Keep one workflow per type, one
write target per transition and the ordered batch behavior.

## Reading a whole workflow

Sumeet wants to judge the total code behind a workflow. At 4e70eb0df,
construction asks the reader to combine a short entry point with a
294-line helper. In atelier-wy9y, keep data, authority, requirements and
changes together and remove unnecessary ceremony across the five cases.
Use one file per workflow as a guide. A project can still import shared
code and combine independent workflows. Compare against the 101 actions
in the seven existing scenarios.

## Introspection in the five examples

At ba0f5097a the seven in-memory scenarios have 101 actions. Sumeet wants
typed states and actions in a transition table. Descriptions explain the
intent of the workflow and the people and actions in it. Keep requirements
as readable predicates. In atelier-cy8h expose the code and evidence to the
agent and test that an edit changes the behavior and the explanation
together. Retain the one-file readability heuristic and keep delivery on hold.
