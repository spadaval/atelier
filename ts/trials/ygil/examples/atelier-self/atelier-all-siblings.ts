// Changed rule #2: contrasting policy where every unfinished mission sibling blocks cutover.
import { engineering } from "@atelier/engineering"
import { requireCheck } from "@atelier/github"
import { allMissionSiblingsBlockCutover } from "./helpers"

export default engineering({
  preset: "latest",
  kinds: ["change", "cutover"],
  mergeRules: {
    add: [requireCheck("ts", { paths: ["ts/**"] })],
  },
  blockers: allMissionSiblingsBlockCutover,
})
