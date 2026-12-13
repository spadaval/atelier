import { engineering } from "@atelier/fixed"
import { naiveSiblingBlockers } from "./rules/blockers"

export default engineering({
  preset: "latest",
  blockers: naiveSiblingBlockers,
})
