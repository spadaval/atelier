import { engineering } from "@atelier/engineering"
import { naiveSiblingBlockers } from "./rules/blockers"

export default engineering({
  preset: "latest",
  blockers: naiveSiblingBlockers,
})
