import { engineering } from "@atelier/fixed"
import { derivedRequiredForBlockers } from "./rules/blockers"

export default engineering({
  preset: "latest",
  blockers: derivedRequiredForBlockers,
})
