// Atelier itself (fixed): identical external surface on `@atelier/fixed`.
import { engineering } from "@atelier/fixed"
import { requireCheck } from "@atelier/github"
import { requiredForCutoverBlockers } from "./helpers"

export default engineering({
  preset: "latest",
  mergeRules: {
    add: [requireCheck("ts", { paths: ["ts/**"] })],
  },
  blockers: requiredForCutoverBlockers,
})
