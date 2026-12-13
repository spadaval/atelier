// Drydock (programmable, project-defined ship stages): adds `ship` stages directly in atelier.ts.
import { engineering } from "@atelier/engineering"
import { decision, project } from "@atelier/workflow"
import { assessShipFreshness, openInAde, ship, shipStagesWorkflow, suitePassed } from "./drydock"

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
    shipStagesWorkflow({ strictFreshness: false }),
  ],
})
