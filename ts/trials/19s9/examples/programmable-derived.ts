import { engineering } from "@atelier/engineering"
import { derivedRequiredForBlockers } from "./rules/blockers"

export default engineering({
  preset: "latest",
  blockers: derivedRequiredForBlockers,
})
