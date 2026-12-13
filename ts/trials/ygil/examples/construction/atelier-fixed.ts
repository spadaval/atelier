// Construction coordination (fixed lifecycle comparison):
// Cannot append same-stage specialist replies (`reply`), cannot `designate`,
// and cannot `reopen` a terminal `done` RFI for a revised drawing.
import { engineering } from "@atelier/fixed"
import { fixedRfiMergeGuard } from "./site"

export default engineering({
  preset: "default",
  mergeRules: {
    add: [fixedRfiMergeGuard],
  },
})
