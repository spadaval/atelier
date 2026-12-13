// Localization (changed rule): enforce `{placeholder}` parity before approval.
import { decision } from "@atelier/workflow"
import { fingerprint, localeReviewer, placeholderParityRule, translation } from "./catalog"

export default decision({
  kind: "translation",
  subject: (item, ctx) => translation(item, ctx, { source: "accepted-base" }),
  revision: (t) => fingerprint(t.source, t.text),
  subjectSource: (t) => `${t.readSource} @ ${t.sourceCommit.slice(0, 12)}`,
  decideBy: (_item, t) => localeReviewer(t.locale),
  rules: [placeholderParityRule],
})
