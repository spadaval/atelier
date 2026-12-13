// Changed rule #1: local-only repository intentionally replaces delivery & review rules.
import { engineering } from "@atelier/engineering"
import { localMergeNoteRequired, localSoloReview, requiredForCutoverBlockers } from "./helpers"

export default engineering({
  preset: "latest",
  kinds: ["change", "cutover"],
  reviewRules: {
    replace: [localSoloReview],
  },
  mergeRules: {
    replace: [localMergeNoteRequired],
  },
  blockers: requiredForCutoverBlockers,
})
