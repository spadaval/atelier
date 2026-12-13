// Localization (changed rule): enforce `{placeholder}` parity before approval.
import { decision } from "@atelier/workflow"
import { fingerprint, localeReviewer, placeholderParityRule, translation } from "./catalog"

export default decision({
  kind: "translation",
  subject: (item, ctx) => translation(item, ctx),
  revision: (t) => fingerprint(t.source, t.text),
  decideBy: (_item, t) => localeReviewer(t.locale),
  rules: [placeholderParityRule],
})
