// Drydock (changed rule): strict freshness refuses `unknown` freshness when untracked maker-kit changes.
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
      subject: (item, ctx) => ship(String(item.fields?.assetId ?? item.id), ctx),
      revision: (s) => s.digest,
      freshness: (s, recorded, item) => assessShipFreshness(s, recorded, item),
      open: (s) => openInAde(s.id, s.digest),
      decideBy: "design-owner",
      strictFreshness: true,
    }),
    shipStagesWorkflow({ strictFreshness: true }),
  ],
})
