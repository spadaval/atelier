# Workflow examples

For the approved API and eval surface see [the delivery contract](architecture.md).
The six supported, editable projects built on `@atelier/workflows` and `atelier eval`
live in [`ts/examples/README.md`](../../../ts/examples/README.md) (`atelier-zhpk`):

- Clean-checkout command: `(cd ts && bun install --frozen-lockfile && bun examples/run.ts)`
- Shared engineering workflow & plain helpers: [`ts/examples/shared/engineering.ts`](../../../ts/examples/shared/engineering.ts)
- Six editable projects:
  - [Atelier](../../../ts/examples/atelier/atelier.ts) + multi-step batch script [`complete-batch.ts`](../../../ts/examples/scripts/complete-batch.ts)
  - [Kiln / Drydock](../../../ts/examples/kiln/atelier.ts) + [`ship.ts`](../../../ts/examples/kiln/ship.ts)
  - [Journal publishing](../../../ts/examples/journal/atelier.ts)
  - [Construction coordination](../../../ts/examples/construction/atelier.ts)
  - [Localization](../../../ts/examples/localization/atelier.ts)
  - [Film production](../../../ts/examples/film/atelier.ts)
- Historical comparison trials remain archived as experiments under [`ts/trials/README.md`](../../../ts/trials/README.md).

The sketches below predate the trials and describe the original use cases, including older API shapes.

## Original walkthrough

Start with a working team. Change one rule, inspect what the next agent
sees and try the action. Read the resulting YAML and the review beside it.
Then change the work itself. Can the team describe a task that has no PR?

These are sketches of six projects. The runnable versions can change every
name here. Show the code behind every import, including local helpers.
The last four use published practices as inspiration. Their precise rules
are fictional choices for the trials.

## Atelier itself

With no file, use the stable engineering preset. Here the maintainers opt
into the evolving methodology, require a CI job on TypeScript changes and define a release
dependency once. Adding a job leaves independent review in force.

```ts
import { engineering } from "@atelier/engineering"
import { requireCheck } from "@atelier/github"

export default engineering({
  preset: "latest",
  beforeMerge: [requireCheck("ts", { paths: ["ts/**"] })],
  blockers(item, work) {
    if (item.kind !== "cutover") return []
    return work.inMission(item.mission).filter(other =>
      other.id !== item.id && other.requiredFor === item.id && !other.finished)
  }
})
```

For example, when the team splits the cutover work, the new child
carries the link in its own record.

```yaml
id: atelier-6tem
kind: change
mission: atelier-lbf7
requiredFor: atelier-k2if
title: Let the lead resolve a review that reaches the round limit
goal: |
  Record the lead’s ruling and why another review is warranted.
  The next agent can pick up the decision without the original thread.
```

The lead sees the
child and reason immediately in that revision. The cutover file stays put.
Show how the project declares that link and how to *replace* the delivery
rule on purpose in a local-only repository. Compare with having every
unfinished sibling block cutover, including unrelated follow-up.

## Kiln, Drydock

One delivery advances several tools. The compiler can work while the game
still ignores its output. The Lance cooling decision concerns the ship
the human saw. An agent editing the ship should see that decision age.

```ts
import { project, decision } from "@atelier/workflow"
import { engineering } from "@atelier/engineering"
import { ship, suitePassed, openInAde } from "./drydock"

export default project({
  workflows: [
    engineering({ kind: "code", beforeFinish: [suitePassed] }),
    decision({
      kind: "design-question",
      subject: q => ship(q.assetId),
      revision: s => s.digest,
      open: s => openInAde(s.id, s.digest),
      decideBy: "design-owner"
    })
  ]
})
```

Here a question refers to a Kiln asset. Also implement the competing
version where the project defines ship stages in TypeScript. Change the
input behind a check. Show which system determines whether the answer
still applies, including a case where freshness is unknown.

## Journal publishing

An editor can decide on the revision or seek further reports after reading
the author's response, as in the [PLOS One editorial process](https://journals.plos.org/plosone/s/editorial-and-peer-review-process).

```ts
import { workflow } from "@atelier/workflow"
import { manuscript, reports, responseLetter } from "./journal"

export default workflow(manuscript, {
  submit: { by: "author", from: "draft", to: "review" },
  revise: { by: "editor", from: "review", requires: [reports], to: "revision" },
  return: { by: "author", from: "revision", requires: [responseLetter], to: "editor" },
  consult: { by: "editor", from: "editor", to: "review" },
  accept: { by: "editor", from: ["editor", "review"], to: "accepted" }
})
```

Run both paths from the same revision. A favorable referee report alone
cannot accept the paper. Keep each decision letter attached to its revision.

## Construction coordination

Several specialists can answer a request for information. A manager can
issue the official response. [Autodesk Build describes the handoffs](https://help.autodesk.com/cloudhelp/ENU/Build-Rfis/files/work-rfis/Process_RFI.html).

```ts
import { workflow } from "@atelier/workflow"
import { rfi, appendReply, selectReply, selectedReply } from "./site"

export default workflow(rfi, {
  reply: { by: "specialist", from: "open", apply: appendReply },
  designate: { by: "manager", from: "open", apply: selectReply },
  close: { by: "manager", from: "open", requires: [selectedReply], to: "closed" },
  reopen: { by: "manager", from: "closed", to: "open" }
})
```

Two replies arrive. Neither moves the request. Reopen it for a revised
drawing and show the earlier answer without treating it as current.

## Localization

[Weblate's translation states](https://docs.weblate.org/en/latest/workflows.html)
allow source changes to send a string back for editing. Our team reviews
each locale separately.

```ts
import { decision } from "@atelier/workflow"
import { translation, fingerprint, localeReviewer } from "./catalog"

export default decision({
  kind: "translation",
  subject: q => translation(q.key, q.locale),
  revision: t => fingerprint(t.source, t.text),
  decideBy: q => localeReviewer(q.locale)
})
```

Edit one translation, then edit the shared source. Which approvals remain
current each time? The old judgments should still be readable.

## Film production

[Flow Production Tracking](https://help.autodesk.com/view/SGSUB/ENU/?contextId=PR_ENTITIES)
links review versions to shots and other entities. Here a supervisor can
select an earlier take after comparing two candidates.

```ts
import { workflow } from "@atelier/workflow"
import { shot, addTake, chooseTake, hasTake } from "./screening"

export default workflow(shot, {
  submit: { by: "artist", from: "review", apply: addTake },
  select: { by: "supervisor", from: "review", requires: [hasTake],
            apply: chooseTake, to: "selected" }
})
```

Select take 3 while take 4 exists. The next agent must recover the exact
choice and rationale. The media stays in the studio's own tools.
