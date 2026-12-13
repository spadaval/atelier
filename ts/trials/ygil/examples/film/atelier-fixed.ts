// Film production (fixed lifecycle comparison):
// Fixed's `review` requires `commit === change.headCommit` (latest tip only) and
// has no `select` action targeting an earlier candidate take.
import { engineering } from "@atelier/fixed"
import { fixedSupervisorOnlyRule } from "./screening"

export default engineering({
  preset: "default",
  reviewRules: {
    add: [fixedSupervisorOnlyRule],
  },
})
