// Journal publishing (fixed lifecycle comparison):
// Can restrict `review` to editors via a custom ReviewRule, but cannot express
// `editor` vs `review` stages, referee `report` accumulation, or `consult`!
import { engineering } from "@atelier/fixed"
import { fixedEditorOnlyReviewRule } from "./journal"

export default engineering({
  preset: "default",
  reviewRules: {
    add: [fixedEditorOnlyReviewRule],
  },
})
