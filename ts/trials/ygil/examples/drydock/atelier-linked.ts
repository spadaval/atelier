// Drydock (programmable, linked asset): Kiln owns the ship asset; Atelier runs
// code work and a linked `design-question` pointing into ADE.
import { engineering } from "@atelier/engineering"
import { decision, project } from "@atelier/workflow"
import { assessShipFreshness, openInAde, ship, suitePassed } from "./drydock"

export default project({
  workflows: [
    engineering({
      kind: "code",
      preset: "latest",
      mergeRules: { add: [suitePassed] },
    }),
    decision({
      kind: "design-question",
      subject: (item, ctx) => ship(String(item.fields?.assetId ?? item.id), ctx, { source: "accepted-base" }),
      revision: (s) => s.digest,
      subjectSource: (s) => `${s.readSource} @ ${s.sourceCommit.slice(0, 12)}`,
      freshness: (s, recorded, item) => assessShipFreshness(s, recorded, item),
      open: (s) => openInAde(s.id, s.digest),
      decideBy: "design-owner",
    }),
  ],
})
